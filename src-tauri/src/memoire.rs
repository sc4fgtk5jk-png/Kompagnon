//! Indication de mémoire uniquement. Ne jamais suspendre les scripts ni détruire la vue.
use tauri::{Emitter, Manager, WebviewWindow};

fn adapter(vue: &WebviewWindow, visible: bool) {
    if matches!(vue.label(), "main" | "carte") {
        let _ = vue.emit_to(vue.label(), "visibilite-carte", visible);
    }
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows::core::Interface;
        // Tauri exécute la fermeture sur le fil de la WebView. Un ancien moteur
        // sans ICoreWebView2_19 garde la politique par défaut.
        let _ = vue.with_webview(move |webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            let Ok(core) = core.cast::<ICoreWebView2_19>() else {
                return;
            };
            let cible = if visible {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            };
            let _ = core.SetMemoryUsageTargetLevel(cible);
        });
    }
}

pub fn initialiser(vue: &WebviewWindow) {
    if let Ok(false) = vue.is_visible() {
        adapter(vue, false);
    }
}

pub fn afficher(vue: &WebviewWindow, visible: bool) {
    let resultat = if visible { vue.show() } else { vue.hide() };
    if resultat.is_ok() {
        adapter(vue, visible);
    }
}

pub fn masquer(fenetre: &tauri::Window) {
    if fenetre.hide().is_ok() {
        if let Some(vue) = fenetre.app_handle().get_webview_window(fenetre.label()) {
            adapter(&vue, false);
        }
    }
}
