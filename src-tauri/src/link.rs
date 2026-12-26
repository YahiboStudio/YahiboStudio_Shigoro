//! Matsuko Editor との受け渡しと、映像のファイル
//!
//! ホームの「.yahibo-studio/link」に置く（Windows のストア版は、アプリのデータの場所がほかのアプリから見えないため）：
//! - `apps/<アプリ>.json`：起動するプログラムの場所。どちらのアプリも、起動するたびに自分の分を書く
//! - `to-editor/`・`to-shigoro/`：渡すもの（1 つにつき 1 つの JSON）。受け取ったら消す
//!
//! 相手は YahiboStudioApp の apps/editor/src-tauri/src/shigoro.rs。形を変えるときは両方をそろえる
use crate::files::{message, write_atomic};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Manager,
};
use tauri_plugin_dialog::DialogExt;

const ME: &str = "shigoro";
const VIDEO: [&str; 7] = ["mp4", "mov", "m4v", "webm", "mkv", "3gp", "avi"];
const MEDIA: [&str; 17] = [
    "mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac", "aif", "aiff", "caf", "weba", "png",
    "jpg", "jpeg", "gif", "webp",
];

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let h = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(h.join(".yahibo-studio").join("link"))
}

fn now() -> Duration {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
}

/// このアプリの場所を書いておく（相手から起動できるように）
pub fn register(app: &AppHandle) {
    let exe = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok());
    if let (Ok(d), Some(exe)) = (dir(app), exe) {
        let d = d.join("apps");
        let _ = fs::create_dir_all(&d);
        let _ = write_atomic(
            &d.join(format!("{ME}.json")),
            json!({ "exe": exe }).to_string().as_bytes(),
        );
    }
}

fn editor(d: &Path) -> Option<PathBuf> {
    let v: Value =
        serde_json::from_str(&fs::read_to_string(d.join("apps/editor.json")).ok()?).ok()?;
    Some(PathBuf::from(v.get("exe")?.as_str()?)).filter(|p| p.is_file())
}

fn put(d: &Path, to: &str, item: &Value) -> Result<(), String> {
    let d = d.join(to);
    fs::create_dir_all(&d).map_err(|e| message(&e))?;
    write_atomic(
        &d.join(format!("{}.json", now().as_nanos())),
        item.to_string().as_bytes(),
    )
    .map_err(|e| message(&e))
}

fn take(d: &Path, to: &str) -> Vec<Value> {
    let Ok(r) = fs::read_dir(d.join(to)) else {
        return vec![];
    };
    let mut l: Vec<PathBuf> = r
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    l.sort();
    l.iter()
        .filter_map(|p| {
            let s = fs::read_to_string(p).ok()?;
            fs::remove_file(p).ok()?;
            serde_json::from_str(&s).ok()
        })
        .collect()
}

#[tauri::command]
pub fn link_has(app: AppHandle) -> bool {
    dir(&app).is_ok_and(|d| editor(&d).is_some())
}

#[tauri::command]
pub async fn link_send(app: AppHandle, item: Value) -> Result<(), String> {
    put(&dir(&app)?, "to-editor", &item)
}

#[tauri::command]
pub async fn link_take(app: AppHandle) -> Result<Vec<Value>, String> {
    Ok(take(&dir(&app)?, "to-shigoro"))
}

/// YahiboStudio App のアプリを起動する（name は --app= の名前）
fn launch(exe: &Path, name: &str) -> Result<(), String> {
    // macOS は .app を開く
    let mac = exe
        .ancestors()
        .find(|p| p.extension().is_some_and(|e| e == "app"));
    let mut c = match mac {
        Some(a) if cfg!(target_os = "macos") => {
            let mut c = Command::new("/usr/bin/open");
            // Matsuko Editor のほかは、引数を受け取れるように新しく起動する（起動した側で、そのアプリに切り替わる）
            if name != "editor" {
                c.arg("-n");
            }
            c.arg("-a").arg(a);
            if name != "editor" {
                c.args(["--args", &format!("--app={name}")]);
            }
            c
        }
        _ => {
            let mut c = Command::new(exe);
            c.arg(format!("--app={name}"));
            c
        }
    };
    run(&mut c)
}

fn run(c: &mut Command) -> Result<(), String> {
    let mut child = c.spawn().map_err(|e| message(&e))?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// Matsuko Editor を起動する。動いていれば、その画面が前に出る
#[tauri::command]
pub async fn link_open(app: AppHandle) -> Result<(), String> {
    let exe = editor(&dir(&app)?).ok_or("Matsuko Editor が見つかりません")?;
    launch(&exe, "editor")
}

/// YahiboStudio のホームを開く。YahiboStudio App が入っていなければ、いつものブラウザでサイトを開く
#[tauri::command]
pub async fn link_home(app: AppHandle) -> Result<(), String> {
    if let Some(exe) = dir(&app).ok().and_then(|d| editor(&d)) {
        return launch(&exe, "portal");
    }
    let (p, a): (&str, &[&str]) = if cfg!(windows) {
        ("rundll32", &["url.dll,FileProtocolHandler"])
    } else if cfg!(target_os = "macos") {
        ("/usr/bin/open", &[])
    } else {
        ("xdg-open", &[])
    };
    run(Command::new(p).args(a).arg("https://yahibostudio.com/app/"))
}

fn free(d: &Path, name: &str) -> PathBuf {
    (1..)
        .map(|i| {
            d.join(if i == 1 {
                format!("{name}.wav")
            } else {
                format!("{name} {i}.wav")
            })
        })
        .find(|p| !p.exists())
        .unwrap()
}

/// 「ミュージック/Shigoro」に、まだない名前で書く。前に送ったファイルは残るので、Matsuko Editor で元に戻せる
#[tauri::command]
pub async fn write_music(app: AppHandle, req: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(data) = req.body() else {
        return Err("データがありません".into());
    };
    let h = req.headers().get("x-name").and_then(|v| v.to_str().ok());
    let name = percent_encoding::percent_decode_str(h.ok_or("名前がありません")?)
        .decode_utf8()
        .map_err(|e| e.to_string())?;
    if name.is_empty() || name.contains(['/', '\\']) || name.starts_with('.') {
        return Err("この名前では保存できません".into());
    }
    let d = app
        .path()
        .audio_dir()
        .or_else(|_| app.path().document_dir())
        .or_else(|_| app.path().home_dir())
        .map_err(|e| e.to_string())?
        .join("Shigoro");
    fs::create_dir_all(&d).map_err(|e| message(&e))?;
    let p = free(&d, &name);
    write_atomic(&p, data).map_err(|e| message(&e))?;
    Ok(p.to_string_lossy().into_owned())
}

fn is_media(p: &Path) -> bool {
    p.is_absolute()
        && p.is_file()
        && p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
            VIDEO
                .iter()
                .chain(&MEDIA)
                .any(|x| e.eq_ignore_ascii_case(x))
        })
}

/// 映像・音声・画像のファイルを、画面で再生できるようにする
#[tauri::command]
pub fn allow_media(app: AppHandle, paths: Vec<String>) {
    for p in paths.iter().map(Path::new).filter(|p| is_media(p)) {
        let _ = app.asset_protocol_scope().allow_file(p);
    }
}

/// Linux（WebKitGTK は asset: の映像を再生できない）：中身を渡す
#[tauri::command]
pub async fn read_media(path: String) -> Result<Response, String> {
    if !is_media(Path::new(&path)) {
        return Err("映像のファイルではありません".into());
    }
    fs::read(path).map(Response::new).map_err(|e| message(&e))
}

#[tauri::command]
pub async fn pick_video(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .add_filter("映像", &VIDEO)
        .pick_file(move |p| {
            let _ = tx.send(p);
        });
    let p = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| e.to_string())?;
    p.map(|p| {
        p.into_path()
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(|e| e.to_string())
    })
    .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 渡して受け取る() {
        let d = std::env::temp_dir().join(format!("shigoro-link-{}", std::process::id()));
        for i in 0..3 {
            put(&d, "to-x", &json!({ "i": i })).unwrap();
        }
        fs::write(d.join("to-x/0.json"), "こわれたもの").unwrap();
        let l = take(&d, "to-x");
        assert_eq!(l, vec![json!({"i":0}), json!({"i":1}), json!({"i":2})]);
        assert!(take(&d, "to-x").is_empty());
        assert!(editor(&d).is_none());
        fs::write(d.join("曲.wav"), "").unwrap();
        assert_eq!(free(&d, "曲"), d.join("曲 2.wav"));
        assert!(is_media(&d.join("曲.wav")));
        assert!(!is_media(Path::new("/etc/passwd")));
        fs::remove_dir_all(d).unwrap();
    }
}
