//! Notices in the Mac's Notification Center, from the RetainNote's page while its window is not the one in front: the AI
//! done, or waiting for the author (`retainnote-action://notify?title=…&body=…&window=…`). A WKWebView has no web
//! notifications of its own. They are the app's (its name and icon); clicking one brings the window it came from forward,
//! shown again if it was shut.
//!
//! NSUserNotificationCenter, as tauri-plugin-notification's own (notify-rust) on the Mac: the newer UserNotifications
//! framework wants an app signed with a developer's certificate, and RetainNote.app is signed ad hoc (build.sh).
#![allow(deprecated)]

use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::ProtocolObject;
use objc2::{define_class, msg_send, ClassType};
use objc2_foundation::{
    NSObject, NSObjectProtocol, NSString, NSUserNotification, NSUserNotificationCenter, NSUserNotificationCenterDelegate,
    NSUserNotificationDefaultSoundName,
};
use tauri::{AppHandle, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "RetainNoteNoticeDelegate"]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    unsafe impl NSUserNotificationCenterDelegate for Delegate {
        #[unsafe(method(userNotificationCenter:didActivateNotification:))]
        fn activated(&self, center: &NSUserNotificationCenter, notification: &NSUserNotification) {
            center.removeDeliveredNotification(notification);
            let label = notification.identifier().map(|id| id.to_string()).unwrap_or_default();
            let label = label.split('|').next().unwrap_or_default();
            if let Some(app) = APP.get() {
                let window = app.get_webview_window(label).or_else(|| app.get_webview_window("main"));
                if let Some(window) = window {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
        }

        // Shown even with the app in front (it is asked only when its window is not).
        #[unsafe(method(userNotificationCenter:shouldPresentNotification:))]
        fn present(&self, _center: &NSUserNotificationCenter, _notification: &NSUserNotification) -> bool {
            true
        }
    }
);

/// The center, once it knows the delegate; None for a program not in an app (`cargo run`: no bundle identifier).
fn center(app: &AppHandle) -> Option<Retained<NSUserNotificationCenter>> {
    let center: Option<Retained<NSUserNotificationCenter>> = unsafe { msg_send![NSUserNotificationCenter::class(), defaultUserNotificationCenter] };
    let center = center?;
    if APP.set(app.clone()).is_ok() {
        let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::class(), new] };
        unsafe { center.setDelegate(Some(ProtocolObject::from_ref(&*delegate))) };
        // The center holds its delegate weakly: this one is kept for as long as the app runs.
        std::mem::forget(delegate);
    }
    Some(center)
}

/// Says `title` and `body` in the Notification Center, for the window labelled `window`; one at a time for each window
/// and message (a later one the same takes its place). Call it on the main thread.
pub fn notify(app: &AppHandle, window: &str, title: &str, body: &str) {
    let Some(center) = center(app) else { return };
    let notification = NSUserNotification::new();
    notification.setTitle(Some(&NSString::from_str(title)));
    if !body.is_empty() {
        notification.setInformativeText(Some(&NSString::from_str(body)));
    }
    notification.setIdentifier(Some(&NSString::from_str(&format!("{window}|{title}|{body}"))));
    notification.setSoundName(Some(unsafe { NSUserNotificationDefaultSoundName }));
    // The one it replaces, taken away first: delivering one with the same identifier shows nothing new.
    for old in center.deliveredNotifications().iter() {
        if old.identifier() == notification.identifier() {
            center.removeDeliveredNotification(&old);
        }
    }
    center.deliverNotification(&notification);
}
