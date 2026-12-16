use std::time::Duration;
use tauri::{
    AppHandle,
    menu::{Menu, MenuItem},
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let menu = Menu::default(app.handle())?;
    let check = MenuItem::new(app, "Check for Updates…", true, None::<&str>)?;
    #[cfg(target_os = "macos")]
    {
        // Tauri puts the application menu first, with About at index zero.
        let items = menu.items()?;
        if let Some(application) = items.first().and_then(|item| item.as_submenu()) {
            application.insert(&check, 1)?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    menu.append(&check)?;
    app.set_menu(menu)?;
    let configured = app.config().plugins.0.contains_key("updater");
    if configured {
        app.handle()
            .plugin(tauri_plugin_updater::Builder::new().build())?;
        start(app.handle(), &check, false)?;
    }
    app.on_menu_event(move |app, event| {
        if event.id() == check.id() {
            if configured {
                let _ = start(app, &check, true);
            } else {
                app.dialog().message("This build has no update source. Install an official release to enable updates.").show(|_| {});
            }
        }
    });
    Ok(())
}

fn start(app: &AppHandle, item: &MenuItem<tauri::Wry>, manual: bool) -> tauri::Result<()> {
    item.set_enabled(false)?;
    let app = app.clone();
    let item = item.clone();
    tauri::async_runtime::spawn(async move {
        let result = check(&app, manual).await;
        let _ = item.set_enabled(true);
        if let Err(error) = result {
            eprintln!("Update check failed: {error}");
            if manual {
                app.dialog()
                    .message(
                        "Couldn’t check for updates. Check your connection and try again later.",
                    )
                    .show(|_| {});
            }
        }
    });
    Ok(())
}

async fn check(app: &AppHandle, manual: bool) -> tauri_plugin_updater::Result<()> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(15))
        .build()?;
    let Some(mut update) = updater.check().await? else {
        if manual {
            app.dialog()
                .message(format!(
                    "Read Your Code {} is up to date.",
                    app.package_info().version
                ))
                .show(|_| {});
        }
        return Ok(());
    };
    let prompt = app
        .dialog()
        .message(format!(
            "Read Your Code {} is available. Download and install it now? The app will restart.",
            update.version
        ))
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Update and Restart".into(),
            "Later".into(),
        ));
    if tauri::async_runtime::spawn_blocking(move || prompt.blocking_show())
        .await
        .unwrap_or(false)
    {
        update.timeout = Some(Duration::from_secs(300));
        match update.download_and_install(|_, _| {}, || {}).await {
            Ok(()) => app.restart(),
            Err(error) => {
                eprintln!("Update failed: {error}");
                app.dialog().message("Couldn’t download, verify or install the update. Choose Check for Updates to try again.").show(|_| {});
            }
        }
    }
    Ok(())
}
