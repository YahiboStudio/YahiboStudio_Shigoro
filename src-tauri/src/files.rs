//! 曲と書き出しのファイル。書けるのは、ダイアログで選んだ場所か、.shigoro のファイルだけ
use std::{
    collections::HashSet,
    fs,
    io::{self, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

/// 曲のファイルの大きさの上限（間違えて大きなファイルを開かないように）
const MAX_SONG: u64 = 256 * 1024 * 1024;

#[derive(Default)]
pub struct Files {
    /// 保存のダイアログで選んだ場所
    pub picked: Mutex<HashSet<PathBuf>>,
    /// 起動のときに開くファイル
    pub opened: Mutex<Option<String>>,
}

pub fn is_song(p: &Path) -> bool {
    p.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("shigoro"))
}

/// 拡張子がなければ付ける
pub fn with_ext(p: PathBuf, ext: &str) -> PathBuf {
    if p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)) {
        return p;
    }
    let mut s = p.into_os_string();
    s.push(".");
    s.push(ext);
    s.into()
}

/// 隣の仮のファイルに書いてから入れ替える。途中で失敗しても、前のファイルは残る
pub fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    // シンボリックリンクなら、リンク先を書き換える
    let path = &fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "ファイル名がありません"))?;
    let mut tmp = std::ffi::OsString::from(".");
    tmp.push(name);
    tmp.push(format!(".{}.tmp", std::process::id()));
    let tmp = path.with_file_name(tmp);
    let r = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        if let Ok(m) = fs::metadata(path) {
            fs::set_permissions(&tmp, m.permissions())?;
        }
        fs::rename(&tmp, path)
    })();
    if r.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    r
}

/// Shigoro で送った WAV に入っている曲のデータ（src/core/wav.ts の shgr）
fn song_in_wav(path: &Path) -> io::Result<Option<String>> {
    let mut f = fs::File::open(path)?;
    let mut h = [0u8; 12];
    if f.read_exact(&mut h).is_err() || &h[..4] != b"RIFF" || &h[8..] != b"WAVE" {
        return Ok(None);
    }
    let mut c = [0u8; 8];
    while f.read_exact(&mut c).is_ok() {
        let n = u64::from(u32::from_le_bytes([c[4], c[5], c[6], c[7]]));
        if &c[..4] == b"shgr" {
            let mut s = String::new();
            f.take(n.min(MAX_SONG)).read_to_string(&mut s)?;
            return Ok(Some(s));
        }
        f.seek(SeekFrom::Current((n + n % 2) as i64))?;
    }
    Ok(None)
}

pub fn read_song(path: &Path) -> Result<String, String> {
    if path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("wav"))
    {
        return song_in_wav(path)
            .map_err(|e| message(&e))?
            .ok_or_else(|| "この WAV には、Shigoro の曲のデータがありません".into());
    }
    if !is_song(path) {
        return Err("Shigoro の曲ではありません".into());
    }
    let len = fs::metadata(path).map_err(|e| message(&e))?.len();
    if len > MAX_SONG {
        return Err("ファイルが大きすぎます".into());
    }
    fs::read_to_string(path).map_err(|e| message(&e))
}

pub fn message(e: &io::Error) -> String {
    match e.kind() {
        io::ErrorKind::NotFound => "ファイルが見つかりません".into(),
        io::ErrorKind::PermissionDenied => "ファイルを使う権限がありません".into(),
        io::ErrorKind::StorageFull => "ディスクの空きが足りません".into(),
        io::ErrorKind::InvalidData => "ファイルを読み込めません。壊れている可能性があります".into(),
        _ => e.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("shigoro-{}-{n}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn 書いて読む() {
        let d = dir("rw");
        let p = d.join("曲.shigoro");
        write_atomic(&p, b"one").unwrap();
        write_atomic(&p, b"two").unwrap();
        assert_eq!(read_song(&p).unwrap(), "two");
        // 仮のファイルが残らない
        assert_eq!(fs::read_dir(&d).unwrap().count(), 1);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn 失敗しても前のファイルが残る() {
        let d = dir("fail");
        assert!(write_atomic(&d.join("ない場所/a.shigoro"), b"x").is_err());
        assert_eq!(fs::read_dir(&d).unwrap().count(), 0);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn wavの中の曲() {
        let d = dir("wav");
        let p = d.join("a.wav");
        let mut w = b"RIFF\0\0\0\0WAVEfmt \x03\0\0\0abc\0data\x02\0\0\0xy".to_vec();
        fs::write(&p, &w).unwrap();
        assert!(read_song(&p).is_err());
        w.extend(b"shgr\x06\0\0\0");
        w.extend("曲曲".as_bytes());
        fs::write(&p, &w).unwrap();
        assert_eq!(read_song(&p).unwrap(), "曲曲");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn 拡張子() {
        assert_eq!(with_ext("a".into(), "wav"), PathBuf::from("a.wav"));
        assert_eq!(with_ext("a.WAV".into(), "wav"), PathBuf::from("a.WAV"));
        assert_eq!(with_ext("v1.2".into(), "wav"), PathBuf::from("v1.2.wav"));
        assert!(read_song(Path::new("/etc/passwd")).is_err());
    }
}
