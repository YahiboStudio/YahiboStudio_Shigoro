//! 保存・開くの画面の「この PC」：フォルダーの中身を一覧にする。
//! 出すのは、フォルダーと曲（.shigoro。開くときは .wav も）だけ。作れるのは新しいフォルダーだけで、ファイルは書き換えない
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
pub struct Item {
    pub name: String,
    pub path: String,
    pub dir: bool,
    pub size: u64,
    /// 更新した時刻（ミリ秒）
    pub mt: Option<u64>,
}

#[derive(Serialize)]
pub struct Listing {
    pub dir: String,
    pub parent: Option<String>,
    pub exists: bool,
    pub items: Vec<Item>,
}

#[derive(Serialize)]
pub struct Place {
    pub id: &'static str,
    pub name: &'static str,
    pub path: String,
}

fn text(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// フォルダーは名前順、曲は新しい順
pub fn list(dir: &Path, wav: bool) -> Vec<Item> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return vec![];
    };
    let mut all: Vec<Item> = rd
        .flatten()
        .filter_map(|e| {
            let (name, p) = (e.file_name().to_string_lossy().into_owned(), e.path());
            if name.starts_with('.') || name.starts_with('$') {
                return None;
            }
            // リンクの先を見る
            let md = std::fs::metadata(&p).ok()?;
            let song = p.extension().is_some_and(|x| {
                x.eq_ignore_ascii_case("shigoro") || (wav && x.eq_ignore_ascii_case("wav"))
            });
            if !md.is_dir() && !song {
                return None;
            }
            Some(Item {
                name,
                path: text(&p),
                dir: md.is_dir(),
                size: if md.is_dir() { 0 } else { md.len() },
                mt: md
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64),
            })
        })
        .collect();
    all.sort_by_key(|x| {
        (
            !x.dir,
            if x.dir { 0 } else { u64::MAX - x.mt.unwrap_or(0) },
            x.name.to_lowercase(),
        )
    });
    all
}

#[tauri::command]
pub async fn dir_list(dir: String, wav: bool) -> Result<Listing, String> {
    let d = PathBuf::from(dir);
    if !d.is_absolute() {
        return Err("フォルダーが見つかりません".into());
    }
    Ok(Listing {
        items: list(&d, wav),
        parent: d.parent().map(text),
        exists: d.is_dir(),
        dir: text(&d),
    })
}

#[tauri::command]
pub fn dir_places(app: AppHandle) -> Vec<Place> {
    let p = app.path();
    [
        ("home", "ホーム", p.home_dir()),
        ("desktop", "デスクトップ", p.desktop_dir()),
        ("documents", "書類", p.document_dir()),
        ("music", "ミュージック", p.audio_dir()),
        ("downloads", "ダウンロード", p.download_dir()),
    ]
    .into_iter()
    .filter_map(|(id, name, d)| {
        d.ok().filter(|d| d.is_dir()).map(|d| Place {
            id,
            name,
            path: text(&d),
        })
    })
    .collect()
}

pub fn make(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let n = name.trim();
    let bad = |c: char| "\\/:*?\"<>|".contains(c) || c.is_control();
    if n.is_empty() || n.starts_with('.') || n.len() > 200 || n.chars().any(bad) {
        return Err("フォルダーの名前に使えない文字があります".into());
    }
    let p = dir.join(n);
    if !dir.is_dir() {
        return Err("フォルダーが見つかりません".into());
    }
    if p.exists() {
        return Err("同じ名前のフォルダーがあります".into());
    }
    std::fs::create_dir(&p).map_err(|e| crate::files::message(&e))?;
    Ok(p)
}

#[tauri::command]
pub async fn dir_make(dir: String, name: String) -> Result<String, String> {
    make(Path::new(&dir), &name).map(|p| text(&p))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn フォルダーと曲だけを出す() {
        let d = std::env::temp_dir().join(format!("shigoro-{}-list", std::process::id()));
        std::fs::create_dir_all(d.join(".hidden")).unwrap();
        for n in ["a.shigoro", "b.WAV", "memo.txt"] {
            std::fs::write(d.join(n), b"x").unwrap();
        }
        let n = |wav| -> Vec<String> { list(&d, wav).into_iter().map(|x| x.name).collect() };
        make(&d, "曲").unwrap();
        assert!(make(&d, "曲").is_err());
        assert!(make(&d, "a/b").is_err() && make(&d, "..").is_err());
        assert_eq!(n(false), ["曲", "a.shigoro"]);
        assert_eq!(n(true).len(), 3);
        std::fs::remove_dir_all(d).unwrap();
    }
}
