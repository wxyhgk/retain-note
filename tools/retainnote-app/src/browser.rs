use std::net::IpAddr;

use block2::RcBlock;
use objc2::{msg_send, runtime::AnyObject, MainThreadMarker};
use objc2_foundation::{NSError, NSProcessInfo, NSString};
use objc2_web_kit::{WKContentWorld, WKWebView};
use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl};

use crate::{open_outside, zoom_of, State};

const LABEL: &str = "sidebar-browser";
// The sidebar keeps its own WebKit cookies and storage on macOS 14 and later.
const STORE: [u8; 16] = *b"retainnote-web01";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub(crate) enum Action {
    Status,
    Place { bounds: Option<Bounds> },
    Navigate { url: String, bounds: Bounds },
    Back,
    Forward,
    Reload,
    OpenOutside,
}

#[derive(Clone, Copy, Deserialize)]
pub(crate) struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    /// A DOM rectangle is in CSS pixels. Tauri needs window-relative points.
    fn rect(self, zoom: f64, width: f64, height: f64) -> Option<Rect> {
        if ![self.x, self.y, self.width, self.height]
            .into_iter()
            .all(f64::is_finite)
        {
            return None;
        }
        let x = (self.x * zoom).clamp(0.0, width);
        let y = (self.y * zoom).clamp(0.0, height);
        let right = ((self.x + self.width) * zoom).clamp(0.0, width);
        let bottom = ((self.y + self.height) * zoom).clamp(0.0, height);
        (right > x && bottom > y).then(|| Rect {
            position: LogicalPosition::new(x, y).into(),
            size: LogicalSize::new(right - x, bottom - y).into(),
        })
    }
}

#[derive(Serialize)]
pub(crate) struct BrowserState {
    url: Option<String>,
    selection_available: bool,
}

fn browser_url(url: &Url) -> bool {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_matches(['[', ']']).trim_end_matches('.');
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => public_address(IpAddr::V4(ip)),
        Ok(IpAddr::V6(ip)) => match ip.to_ipv4_mapped() {
            Some(ip) => public_address(IpAddr::V4(ip)),
            None => public_address(IpAddr::V6(ip)),
        },
        Err(_) => host.contains('.') && !host.ends_with(".localhost") && !host.ends_with(".local"),
    }
}

fn public_address(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => {
            !ip.is_loopback()
                && !ip.is_private()
                && !ip.is_link_local()
                && !ip.is_unspecified()
                && !ip.is_broadcast()
                && !ip.is_multicast()
                && ip.octets()[0] != 0
        }
        IpAddr::V6(ip) => {
            !ip.is_loopback()
                && !ip.is_unspecified()
                && !ip.is_multicast()
                && !ip.is_unique_local()
                && !ip.is_unicast_link_local()
        }
    }
}

fn checked_url(value: &str) -> Result<Url, &'static str> {
    Url::parse(value)
        .ok()
        .filter(browser_url)
        .ok_or("unsupported-url")
}

fn current(app: &AppHandle) -> BrowserState {
    BrowserState {
        selection_available: true,
        url: app
            .get_webview(LABEL)
            .and_then(|webview| webview.url().ok())
            .filter(browser_url)
            .map(|url| url.into()),
    }
}

fn changed(app: &AppHandle, url: &Url) {
    if let Some(main) = app.get_webview("main") {
        let url = serde_json::to_string(url.as_str()).unwrap();
        let _ = main.eval(format!(
            "window.dispatchEvent(new CustomEvent('retainnote-browser-url', {{detail: {url}}}))"
        ));
    }
}

pub(crate) fn hide_sidebar(app: &AppHandle) {
    if let Some(view) = app.get_webview(LABEL) {
        let _ = view.hide();
    }
}

fn create(main: &Webview, url: Url, rect: Rect) -> tauri::Result<Webview> {
    let app = main.app_handle().clone();
    let persistent = NSProcessInfo::processInfo()
        .operatingSystemVersion()
        .majorVersion
        >= 14;
    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(url))
        .focused(false)
        .devtools(false)
        .disable_drag_drop_handler()
        .incognito(!persistent)
        .data_store_identifier(STORE)
        .on_navigation(browser_url)
        .on_permission_request(|_, _| PermissionResponse::Deny)
        .on_download(|_, _| false)
        .on_new_window(|url, _| {
            // Open HTTP(S) links that require a new window in the system browser.
            if browser_url(&url) {
                open_outside(url.as_str());
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |_, event| {
            if event.event() == PageLoadEvent::Finished {
                changed(&app, event.url());
            }
        });
    main.window().add_child(builder, rect.position, rect.size)
}

fn place(main: &Webview, bounds: Bounds) -> Result<Rect, &'static str> {
    let window = main.window();
    let scale = window.scale_factor().map_err(|_| "bounds")?;
    let size = window
        .inner_size()
        .map_err(|_| "bounds")?
        .to_logical::<f64>(scale);
    bounds
        .rect(zoom_of(main.app_handle()), size.width, size.height)
        .ok_or("bounds")
}

fn authorized(main: &Webview) -> bool {
    if main.label() != "main" {
        return false;
    }
    let Ok(url) = main.url() else { return false };
    let state = main.state::<State>();
    let expected = state.retainnote_url.lock().unwrap();
    url.path() == "/retainnote"
        && expected
            .as_ref()
            .is_some_and(|page| page.origin() == url.origin())
}

/// Read only the user's selection in the top document, using WebKit's isolated script world.
#[tauri::command]
pub(crate) async fn sidebar_browser_selection(webview: Webview) -> Result<String, &'static str> {
    if !authorized(&webview) {
        return Err("unauthorized");
    }
    let child = webview
        .app_handle()
        .get_webview(LABEL)
        .filter(|child| child.url().is_ok_and(|url| browser_url(&url)))
        .ok_or("no-page")?;
    let (send, mut received) = tauri::async_runtime::channel(1);
    child
        .with_webview(move |view| {
            let main = MainThreadMarker::new().expect("WebKit runs on the main thread");
            let script = NSString::from_str(
                "Array.from(window.getSelection()?.toString().trim() ?? '').slice(0, 12000).join('')",
            );
            let completion = RcBlock::new(move |value: *mut AnyObject, error: *mut NSError| {
                let text = if error.is_null() {
                    unsafe { value.as_ref() }.and_then(AnyObject::downcast_ref::<NSString>)
                } else {
                    None
                };
                let _ = send.try_send(text.map(ToString::to_string).ok_or("selection"));
            });
            unsafe {
                let view = &*view.inner().cast::<WKWebView>();
                let world = WKContentWorld::defaultClientWorld(main);
                view.evaluateJavaScript_inFrame_inContentWorld_completionHandler(
                    &script, None, &world, Some(&completion),
                );
            }
        })
        .map_err(|_| "webview")?;
    received.recv().await.ok_or("webview")?
}

#[tauri::command]
pub(crate) fn sidebar_browser(
    webview: Webview,
    action: Action,
) -> Result<BrowserState, &'static str> {
    if !authorized(&webview) {
        return Err("unauthorized");
    }
    let app = webview.app_handle();
    let child = app.get_webview(LABEL);
    let result = match (action, child) {
        (Action::Status, _) | (Action::Place { .. }, None) => Ok(()),
        (Action::Place { bounds: None }, Some(child)) => child.hide(),
        (
            Action::Place {
                bounds: Some(bounds),
            },
            Some(child),
        ) => child
            .set_bounds(place(&webview, bounds)?)
            .and_then(|_| child.show()),
        (Action::Navigate { url, bounds }, child) => {
            let url = checked_url(&url)?;
            let rect = place(&webview, bounds)?;
            match child {
                Some(child) => child
                    .set_bounds(rect)
                    .and_then(|_| child.show())
                    .and_then(|_| child.navigate(url)),
                None => create(&webview, url, rect).map(|_| ()),
            }
        }
        (Action::Back, Some(child)) => child.with_webview(|view| unsafe {
            let _: *mut AnyObject = msg_send![view.inner().cast::<AnyObject>(), goBack];
        }),
        (Action::Forward, Some(child)) => child.with_webview(|view| unsafe {
            let _: *mut AnyObject = msg_send![view.inner().cast::<AnyObject>(), goForward];
        }),
        (Action::Reload, Some(child)) => child.reload(),
        (Action::OpenOutside, Some(child)) => {
            if let Ok(url) = child.url() {
                if browser_url(&url) {
                    open_outside(url.as_str());
                }
            }
            Ok(())
        }
        _ => Ok(()),
    };
    result.map_err(|_| "webview")?;
    Ok(current(app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sidebar_navigation_accepts_normal_web_urls() {
        assert!(checked_url("https://pubchem.ncbi.nlm.nih.gov/").is_ok());
        assert!(checked_url("http://example.org/").is_ok());
    }

    #[test]
    fn sidebar_navigation_rejects_local_and_app_urls() {
        for url in [
            "file:///tmp/test",
            "retainnote-action://notify",
            "tauri://localhost/index.html",
            "http://localhost:4400/retainnote",
            "http://localhost.:4400/retainnote",
            "http://127.0.0.2:4400/retainnote",
            "http://[::ffff:127.0.0.1]:4400/retainnote",
            "http://[::1]:4400/retainnote",
            "http://192.168.0.1/",
            "https://user:password@example.org/",
        ] {
            assert!(checked_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn sidebar_bounds_follow_page_zoom_and_clip_to_the_window() {
        let bounds = Bounds {
            x: 400.0,
            y: 50.0,
            width: 300.0,
            height: 600.0,
        };
        let rect = bounds.rect(1.25, 820.0, 560.0).unwrap();
        assert_eq!(rect.position, LogicalPosition::new(500.0, 62.5).into());
        assert_eq!(rect.size, LogicalSize::new(320.0, 497.5).into());
        assert!(bounds.rect(1.25, 200.0, 560.0).is_none());
    }
}
