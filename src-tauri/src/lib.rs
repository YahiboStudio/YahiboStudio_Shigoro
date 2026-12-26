//! Shigoro のデスクトップ版。画面と音はブラウザ版と同じもの（dist）を使い、ここではファイルだけを受け持つ
mod browse;
mod files;
mod link;

use files::{is_song, message, with_ext, write_atomic, Files};
use std::path::PathBuf;
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Emitter, Manager, State,
};
use tauri_plugin_dialog::DialogExt;

fn label(ext: &str) -> &'static str {
    if ext == "wav" {
        "WAV"
    } else {
        "Shigoro の曲"
    }
}

/// 保存先を選ぶ。やめたら None
#[tauri::command]
async fn pick_save(
    app: AppHandle,
    st: State<'_, Files>,
    name: String,
    ext: String,
) -> Result<Option<String>, String> {
    if ext != "wav" && ext != "shigoro" {
        return Err("この形式では保存できません".into());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .add_filter(label(&ext), &[&ext])
        .set_file_name(name)
        .save_file(move |p| {
            let _ = tx.send(p);
        });
    let p = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| e.to_string())?;
    let Some(p) = p else { return Ok(None) };
    let picked = p.into_path().map_err(|e| e.to_string())?;
    let path = with_ext(picked.clone(), &ext);
    // 拡張子を足した名前のファイルがすでにあるときは、確認なしに上書きしない
    if path != picked && path.exists() {
        return Err("同じ名前のファイルがあります。拡張子まで入力してください".into());
    }
    st.picked.lock().unwrap().insert(path.clone());
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn pick_open(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .add_filter(label("shigoro"), &["shigoro", "wav"])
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

#[tauri::command]
async fn read_song(path: String) -> Result<String, String> {
    files::read_song(&PathBuf::from(path))
}

/// 中身はそのままのバイト列、場所はヘッダー x-path（URL エンコード）で受け取る
#[tauri::command]
async fn write_file(req: Request<'_>, st: State<'_, Files>) -> Result<(), String> {
    let InvokeBody::Raw(data) = req.body() else {
        return Err("データがありません".into());
    };
    let h = req.headers().get("x-path").and_then(|v| v.to_str().ok());
    let path = percent_encoding::percent_decode_str(h.ok_or("保存先がありません")?)
        .decode_utf8()
        .map_err(|e| e.to_string())?;
    let path = PathBuf::from(path.as_ref());
    if !path.is_absolute() || !(is_song(&path) || st.picked.lock().unwrap().contains(&path)) {
        return Err("この場所には保存できません".into());
    }
    write_atomic(&path, data).map_err(|e| message(&e))
}

/// 起動のときに渡されたファイル（1 回だけ返す）
#[tauri::command]
fn opened_file(st: State<'_, Files>) -> Option<String> {
    st.opened.lock().unwrap().take()
}

fn song_arg(args: impl IntoIterator<Item = String>, cwd: Option<&str>) -> Option<String> {
    args.into_iter()
        .skip(1)
        .find(|a| is_song(&PathBuf::from(a)))
        .map(|a| match cwd {
            Some(c) => PathBuf::from(c).join(a).to_string_lossy().into_owned(),
            None => std::path::absolute(&a)
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or(a),
        })
}

pub fn run() {
    let files = Files::default();
    *files.opened.lock().unwrap() = song_arg(std::env::args(), None);
    tauri::Builder::default()
        // 2 つ目の起動は、今の画面で開く
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if let Some(p) = song_arg(args, Some(&cwd)) {
                let _ = app.emit("open-file", p);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(files)
        .invoke_handler(tauri::generate_handler![
            pick_save,
            pick_open,
            read_song,
            write_file,
            opened_file,
            browse::dir_list,
            browse::dir_places,
            browse::dir_make,
            link::link_has,
            link::link_send,
            link::link_take,
            link::link_open,
            link::link_home,
            link::write_music,
            link::allow_media,
            link::read_media,
            link::pick_video
        ])
        .setup(|app| {
            link::register(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Shigoro を起動できませんでした")
        .run(|_app, _e| {
            // macOS は、ファイルをイベントで受け取る
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _e {
                if let Some(p) = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .find(|p| is_song(p))
                {
                    let p = p.to_string_lossy().into_owned();
                    *_app.state::<Files>().opened.lock().unwrap() = Some(p.clone());
                    let _ = _app.emit("open-file", p);
                }
            }
        });
}
