//! UI Automation tree and element checks on a dedicated MTA thread.

use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::mpsc::{self, Sender};
use std::thread::sleep;
use std::time::Duration;

use serde_json::{json, Value};
use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::Variant::{
    VariantGetElementCount, VariantGetInt32Elem, VariantToBoolean, VariantToInt32,
    VariantToStringAlloc, VARIANT,
};
use windows::Win32::UI::Accessibility::{
    AutomationElementMode_Full, CUIAutomation, IUIAutomation, IUIAutomationCacheRequest,
    IUIAutomationElement, IUIAutomationScrollItemPattern, IUIAutomationTreeWalker,
    TreeScope_Subtree,
};

use crate::protocol::{self, Failure, Outcome};
use crate::win::{self, Target};

pub enum Job {
    Tree {
        id: Value,
        window: usize,
        pid: u32,
        max: usize,
    },
    Check {
        id: Value,
        window: usize,
        pid: u32,
        key: String,
    },
}

pub fn start() -> Sender<Job> {
    let (tx, rx) = mpsc::channel::<Job>();
    std::thread::Builder::new()
        .name("uia".to_string())
        .spawn(move || unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let automation: windows::core::Result<IUIAutomation> = CoCreateInstance(
                &CUIAutomation,
                None::<&windows::core::IUnknown>,
                CLSCTX_INPROC_SERVER,
            );
            let mut known = Known::new();
            let automation = match automation {
                Ok(value) => value,
                Err(error) => {
                    eprintln!("desktop helper could not start UI Automation: {error}");
                    while let Ok(job) = rx.recv() {
                        match job {
                            Job::Tree { id, .. } | Job::Check { id, .. } => {
                                protocol::error(&id, "failed", "UI Automation is not available.")
                            }
                        }
                    }
                    return;
                }
            };
            while let Ok(job) = rx.recv() {
                match job {
                    Job::Tree {
                        id,
                        window,
                        pid,
                        max,
                    } => {
                        let target = Target { window, pid };
                        match run_tree(&automation, &target, max, &mut known) {
                            Ok(result) => protocol::ok(&id, result),
                            Err(error) => protocol::error(&id, error.code, &error.message),
                        }
                    }
                    Job::Check {
                        id,
                        window,
                        pid,
                        key,
                    } => {
                        let target = Target { window, pid };
                        match run_check(&automation, &target, &key, &known) {
                            Ok(result) => protocol::ok(&id, result),
                            Err(error) => protocol::error(&id, error.code, &error.message),
                        }
                    }
                }
            }
        })
        .expect("uia thread");
    tx
}

/// The patterns we report; each has a cached availability property.
fn pattern_checks() -> Vec<(
    &'static str,
    windows::Win32::UI::Accessibility::UIA_PROPERTY_ID,
)> {
    use windows::Win32::UI::Accessibility::*;
    vec![
        ("invoke", UIA_IsInvokePatternAvailablePropertyId),
        ("value", UIA_IsValuePatternAvailablePropertyId),
        ("toggle", UIA_IsTogglePatternAvailablePropertyId),
        (
            "selectionItem",
            UIA_IsSelectionItemPatternAvailablePropertyId,
        ),
        (
            "expandCollapse",
            UIA_IsExpandCollapsePatternAvailablePropertyId,
        ),
        ("scrollItem", UIA_IsScrollItemPatternAvailablePropertyId),
        ("scroll", UIA_IsScrollPatternAvailablePropertyId),
        ("text", UIA_IsTextPatternAvailablePropertyId),
        ("rangeValue", UIA_IsRangeValuePatternAvailablePropertyId),
        ("grid", UIA_IsGridPatternAvailablePropertyId),
        ("gridItem", UIA_IsGridItemPatternAvailablePropertyId),
        ("selection", UIA_IsSelectionPatternAvailablePropertyId),
        ("window", UIA_IsWindowPatternAvailablePropertyId),
        (
            "legacyIAccessible",
            UIA_IsLegacyIAccessiblePatternAvailablePropertyId,
        ),
    ]
}

fn cache_properties() -> Vec<windows::Win32::UI::Accessibility::UIA_PROPERTY_ID> {
    use windows::Win32::UI::Accessibility::*;
    let mut ids = vec![
        UIA_RuntimeIdPropertyId,
        UIA_ControlTypePropertyId,
        UIA_NamePropertyId,
        UIA_ValueValuePropertyId,
        UIA_IsPasswordPropertyId,
        UIA_IsEnabledPropertyId,
        UIA_HasKeyboardFocusPropertyId,
        UIA_IsOffscreenPropertyId,
        UIA_BoundingRectanglePropertyId,
        UIA_ToggleToggleStatePropertyId,
        UIA_SelectionItemIsSelectedPropertyId,
    ];
    for (_, id) in pattern_checks() {
        ids.push(id);
    }
    ids
}

fn create_cache(automation: &IUIAutomation) -> windows::core::Result<IUIAutomationCacheRequest> {
    unsafe {
        let cache = automation.CreateCacheRequest()?;
        cache.SetTreeScope(TreeScope_Subtree)?;
        let condition = automation.ControlViewCondition()?;
        cache.SetTreeFilter(&condition)?;
        // Full, so `check` can ask the elements of the last tree again without searching for them.
        cache.SetAutomationElementMode(AutomationElementMode_Full)?;
        for id in cache_properties() {
            cache.AddProperty(id)?;
        }
        Ok(cache)
    }
}

fn variant_string(var: &VARIANT) -> String {
    unsafe {
        match VariantToStringAlloc(var) {
            Ok(ptr) => {
                if ptr.0.is_null() {
                    return String::new();
                }
                let mut len = 0usize;
                while *ptr.0.add(len) != 0 {
                    len += 1;
                }
                let text = String::from_utf16_lossy(std::slice::from_raw_parts(ptr.0, len));
                CoTaskMemFree(Some(ptr.0 as *const c_void));
                text
            }
            Err(_) => {
                if let Ok(value) = VariantToBoolean(var) {
                    return if value.as_bool() {
                        "true".to_string()
                    } else {
                        "false".to_string()
                    };
                }
                if let Ok(value) = VariantToInt32(var) {
                    return value.to_string();
                }
                String::new()
            }
        }
    }
}

fn variant_bool(var: &VARIANT) -> bool {
    unsafe {
        if let Ok(value) = VariantToBoolean(var) {
            return value.as_bool();
        }
        if let Ok(value) = VariantToInt32(var) {
            return value != 0;
        }
        false
    }
}

fn variant_ints(var: &VARIANT) -> Vec<i32> {
    unsafe {
        let count = VariantGetElementCount(var);
        if count == 0 || count > 64 {
            return Vec::new();
        }
        let mut values = Vec::with_capacity(count as usize);
        for index in 0..count {
            let Ok(value) = VariantGetInt32Elem(var, index) else {
                return Vec::new();
            };
            values.push(value);
        }
        values
    }
}

fn runtime_key_property(element: &IUIAutomationElement, cached: bool) -> String {
    let var = unsafe {
        if cached {
            element
                .GetCachedPropertyValue(windows::Win32::UI::Accessibility::UIA_RuntimeIdPropertyId)
        } else {
            element
                .GetCurrentPropertyValue(windows::Win32::UI::Accessibility::UIA_RuntimeIdPropertyId)
        }
    };
    if let Ok(var) = var {
        let ints = variant_ints(&var);
        if !ints.is_empty() {
            return ints
                .iter()
                .map(i32::to_string)
                .collect::<Vec<_>>()
                .join(".");
        }
    }
    String::new()
}

fn role_name(control_type: i32) -> &'static str {
    use windows::Win32::UI::Accessibility::*;
    match control_type {
        x if x == UIA_ButtonControlTypeId.0 => "button",
        x if x == UIA_CalendarControlTypeId.0 => "calendar",
        x if x == UIA_CheckBoxControlTypeId.0 => "checkbox",
        x if x == UIA_ComboBoxControlTypeId.0 => "combobox",
        x if x == UIA_EditControlTypeId.0 => "edit",
        x if x == UIA_HyperlinkControlTypeId.0 => "hyperlink",
        x if x == UIA_ImageControlTypeId.0 => "image",
        x if x == UIA_ListItemControlTypeId.0 => "listitem",
        x if x == UIA_ListControlTypeId.0 => "list",
        x if x == UIA_MenuControlTypeId.0 => "menu",
        x if x == UIA_MenuBarControlTypeId.0 => "menubar",
        x if x == UIA_MenuItemControlTypeId.0 => "menuitem",
        x if x == UIA_ProgressBarControlTypeId.0 => "progressbar",
        x if x == UIA_RadioButtonControlTypeId.0 => "radiobutton",
        x if x == UIA_ScrollBarControlTypeId.0 => "scrollbar",
        x if x == UIA_SliderControlTypeId.0 => "slider",
        x if x == UIA_SpinnerControlTypeId.0 => "spinner",
        x if x == UIA_StatusBarControlTypeId.0 => "statusbar",
        x if x == UIA_TabControlTypeId.0 => "tab",
        x if x == UIA_TabItemControlTypeId.0 => "tabitem",
        x if x == UIA_TextControlTypeId.0 => "text",
        x if x == UIA_ToolBarControlTypeId.0 => "toolbar",
        x if x == UIA_ToolTipControlTypeId.0 => "tooltip",
        x if x == UIA_TreeControlTypeId.0 => "tree",
        x if x == UIA_TreeItemControlTypeId.0 => "treeitem",
        x if x == UIA_CustomControlTypeId.0 => "custom",
        x if x == UIA_GroupControlTypeId.0 => "group",
        x if x == UIA_ThumbControlTypeId.0 => "thumb",
        x if x == UIA_DataGridControlTypeId.0 => "datagrid",
        x if x == UIA_DataItemControlTypeId.0 => "dataitem",
        x if x == UIA_DocumentControlTypeId.0 => "document",
        x if x == UIA_SplitButtonControlTypeId.0 => "splitbutton",
        x if x == UIA_WindowControlTypeId.0 => "window",
        x if x == UIA_PaneControlTypeId.0 => "pane",
        x if x == UIA_HeaderControlTypeId.0 => "header",
        x if x == UIA_HeaderItemControlTypeId.0 => "headeritem",
        x if x == UIA_TableControlTypeId.0 => "table",
        x if x == UIA_TitleBarControlTypeId.0 => "titlebar",
        x if x == UIA_SeparatorControlTypeId.0 => "separator",
        _ => "unknown",
    }
}

fn patterns_for(element: &IUIAutomationElement, cached: bool) -> Vec<&'static str> {
    let mut found = Vec::new();
    for (name, id) in pattern_checks() {
        let value = unsafe {
            if cached {
                element.GetCachedPropertyValue(id)
            } else {
                element.GetCurrentPropertyValue(id)
            }
        };
        if let Ok(var) = value {
            if variant_bool(&var) {
                found.push(name);
            }
        }
    }
    found
}

fn element_name(element: &IUIAutomationElement, cached: bool) -> String {
    let value = unsafe {
        if cached {
            element.CachedName()
        } else {
            element.CurrentName()
        }
    };
    value
        .map(|text| text.display().to_string())
        .unwrap_or_default()
}

fn element_password(element: &IUIAutomationElement, cached: bool) -> bool {
    let value = unsafe {
        if cached {
            element.CachedIsPassword()
        } else {
            element.CurrentIsPassword()
        }
    };
    value.map(|flag| flag.as_bool()).unwrap_or(false)
}

fn element_bool(
    element: &IUIAutomationElement,
    cached: bool,
    cached_fn: unsafe fn(&IUIAutomationElement) -> windows::core::Result<windows::core::BOOL>,
    current_fn: unsafe fn(&IUIAutomationElement) -> windows::core::Result<windows::core::BOOL>,
) -> bool {
    let result = unsafe {
        if cached {
            cached_fn(element)
        } else {
            current_fn(element)
        }
    };
    result.map(|flag| flag.as_bool()).unwrap_or(false)
}

fn element_value(element: &IUIAutomationElement, cached: bool) -> String {
    let var = unsafe {
        if cached {
            element
                .GetCachedPropertyValue(windows::Win32::UI::Accessibility::UIA_ValueValuePropertyId)
        } else {
            element.GetCurrentPropertyValue(
                windows::Win32::UI::Accessibility::UIA_ValueValuePropertyId,
            )
        }
    };
    var.map(|var| variant_string(&var)).unwrap_or_default()
}

/// A boolean or number property as text, such as "true" or "1". Empty when it can't be read.
fn element_text(
    element: &IUIAutomationElement,
    cached: bool,
    id: windows::Win32::UI::Accessibility::UIA_PROPERTY_ID,
) -> String {
    let var = unsafe {
        if cached {
            element.GetCachedPropertyValue(id)
        } else {
            element.GetCurrentPropertyValue(id)
        }
    };
    var.map(|var| variant_string(&var)).unwrap_or_default()
}

fn element_rect(element: &IUIAutomationElement, cached: bool) -> RECT {
    let result = unsafe {
        if cached {
            element.CachedBoundingRectangle()
        } else {
            element.CurrentBoundingRectangle()
        }
    };
    result.unwrap_or_default()
}

fn element_control_type(element: &IUIAutomationElement, cached: bool) -> i32 {
    let result = unsafe {
        if cached {
            element.CachedControlType()
        } else {
            element.CurrentControlType()
        }
    };
    result.map(|value| value.0).unwrap_or(0)
}

fn build_node(
    element: &IUIAutomationElement,
    cached: bool,
    key: String,
    parent_key: Option<&str>,
    origin: &RECT,
) -> Value {
    let password = element_password(element, cached);
    let name = protocol::truncate_chars(&element_name(element, cached), 500);
    let rect = element_rect(element, cached);
    let patterns = patterns_for(element, cached);
    let mut object = serde_json::Map::new();
    object.insert("key".to_string(), json!(key));
    object.insert("parent".to_string(), json!(parent_key.unwrap_or("")));
    object.insert(
        "role".to_string(),
        json!(role_name(element_control_type(element, cached))),
    );
    object.insert("name".to_string(), json!(name));
    if !password && patterns.contains(&"value") {
        let value = protocol::truncate_chars(&element_value(element, cached), 500);
        if !value.is_empty() {
            object.insert("value".to_string(), json!(value));
        }
    }
    if patterns.contains(&"toggle") {
        let toggled = element_text(
            element,
            cached,
            windows::Win32::UI::Accessibility::UIA_ToggleToggleStatePropertyId,
        );
        match toggled.as_str() {
            "1" => object.insert("toggled".to_string(), json!("on")),
            "2" => object.insert("toggled".to_string(), json!("partly")),
            _ => None,
        };
    }
    if patterns.contains(&"selectionItem") {
        let selected = element_text(
            element,
            cached,
            windows::Win32::UI::Accessibility::UIA_SelectionItemIsSelectedPropertyId,
        );
        if selected.eq_ignore_ascii_case("true") || selected == "1" || selected == "-1" {
            object.insert("selected".to_string(), json!(true));
        }
    }
    object.insert("password".to_string(), json!(password));
    object.insert(
        "enabled".to_string(),
        json!(element_bool(
            element,
            cached,
            IUIAutomationElement::CachedIsEnabled,
            IUIAutomationElement::CurrentIsEnabled
        )),
    );
    object.insert(
        "focused".to_string(),
        json!(element_bool(
            element,
            cached,
            IUIAutomationElement::CachedHasKeyboardFocus,
            IUIAutomationElement::CurrentHasKeyboardFocus
        )),
    );
    object.insert(
        "offscreen".to_string(),
        json!(element_bool(
            element,
            cached,
            IUIAutomationElement::CachedIsOffscreen,
            IUIAutomationElement::CurrentIsOffscreen
        )),
    );
    object.insert("x".to_string(), json!(rect.left - origin.left));
    object.insert("y".to_string(), json!(rect.top - origin.top));
    object.insert("width".to_string(), json!(rect.right - rect.left));
    object.insert("height".to_string(), json!(rect.bottom - rect.top));
    object.insert("patterns".to_string(), json!(patterns));
    Value::Object(object)
}

/// Rows of classic Windows lists have no id of their own, so they get one from their place in the parent.
fn place_key(parent: Option<&str>, index: usize) -> String {
    format!("{}/{index}", parent.unwrap_or(""))
}

fn is_place_key(key: &str) -> bool {
    key.contains('/')
}

/// Whether `found` is `element`. Without an id, the same kind, name and place count as the same.
fn is_same(found: &IUIAutomationElement, element: &IUIAutomationElement, wanted: &str) -> bool {
    if !is_place_key(wanted) {
        return runtime_key_property(found, false) == wanted;
    }
    let (a, b) = (element_rect(found, false), element_rect(element, false));
    runtime_key_property(found, false).is_empty()
        && (a.left, a.top, a.right, a.bottom) == (b.left, b.top, b.right, b.bottom)
        && element_control_type(found, false) == element_control_type(element, false)
        && element_name(found, false) == element_name(element, false)
}

unsafe fn cached_children(element: &IUIAutomationElement) -> Vec<IUIAutomationElement> {
    let mut list = Vec::new();
    if let Ok(array) = element.GetCachedChildren() {
        if let Ok(len) = array.Length() {
            for index in 0..len {
                if let Ok(child) = array.GetElement(index) {
                    list.push(child);
                }
            }
        }
    }
    list
}

/// The elements of the last tree, by key.
type Known = HashMap<String, (IUIAutomationElement, Option<String>)>;

fn run_tree(
    automation: &IUIAutomation,
    target: &Target,
    max: usize,
    known: &mut Known,
) -> Outcome<Value> {
    known.clear();
    let max = max.clamp(1, 20_000);
    let frame = target.frame();
    unsafe {
        let cache = create_cache(automation).map_err(|error| {
            Failure::failed(format!("Could not prepare the element cache: {error}"))
        })?;
        let root = automation
            .ElementFromHandleBuildCache(target.hwnd(), &cache)
            .map_err(|_| Failure::gone())?;
        let mut nodes = Vec::with_capacity(max.min(256));
        let mut cut = false;
        let mut stack: Vec<(IUIAutomationElement, Option<String>, usize)> = vec![(root, None, 0)];
        while let Some((element, parent_key, index)) = stack.pop() {
            if nodes.len() >= max {
                cut = true;
                break;
            }
            let mut key = runtime_key_property(&element, true);
            if key.is_empty() {
                key = place_key(parent_key.as_deref(), index);
            }
            let node = build_node(&element, true, key.clone(), parent_key.as_deref(), &frame);
            nodes.push(node);
            known.insert(key.clone(), (element.clone(), parent_key));
            let mut children = cached_children(&element);
            if nodes.len() + stack.len() + children.len() > max {
                cut = true;
            }
            let last = children.len();
            children.reverse();
            for (back, child) in children.into_iter().enumerate() {
                stack.push((child, Some(key.clone()), last - 1 - back));
            }
        }
        Ok(json!({ "nodes": nodes, "cut": cut }))
    }
}

unsafe fn find_fresh(
    walker: &IUIAutomationTreeWalker,
    root: &IUIAutomationElement,
    wanted: &str,
) -> Option<(IUIAutomationElement, Option<String>)> {
    let mut stack: Vec<(IUIAutomationElement, Option<String>)> = vec![(root.clone(), None)];
    while let Some((element, parent_key)) = stack.pop() {
        let key = runtime_key_property(&element, false);
        if key == wanted {
            return Some((element, parent_key));
        }
        let mut children = Vec::new();
        let mut child = walker.GetFirstChildElement(&element).ok();
        let mut guard = 0;
        while let Some(current) = child {
            guard += 1;
            if guard > 100_000 {
                break;
            }
            children.push(current.clone());
            child = walker.GetNextSiblingElement(&current).ok();
        }
        children.reverse();
        for child in children {
            stack.push((child, Some(key.clone())));
        }
    }
    None
}

fn run_check(
    automation: &IUIAutomation,
    target: &Target,
    wanted: &str,
    known: &Known,
) -> Outcome<Value> {
    unsafe {
        let frame = target.frame();
        let root = automation
            .ElementFromHandle(target.hwnd())
            .map_err(|_| Failure::gone())?;
        let walker = automation.ControlViewWalker().map_err(|error| {
            Failure::failed(format!("Could not open the control view: {error}"))
        })?;
        // An element that is gone doesn't answer with its key any more. Whether it is in this window
        // is checked below, at the place where it would be used.
        let (element, parent_key) = known
            .get(wanted)
            .filter(|(element, _)| {
                // A row that is gone has no kind any more, and the app checks its name.
                if is_place_key(wanted) {
                    element.CurrentControlType().is_ok_and(|kind| kind.0 != 0)
                } else {
                    runtime_key_property(element, false) == wanted
                }
            })
            .cloned()
            .or_else(|| {
                if is_place_key(wanted) {
                    None
                } else {
                    find_fresh(&walker, &root, wanted)
                }
            })
            .ok_or_else(|| Failure::new("changed", "The element is no longer there."))?;
        let mut cached = false;
        let mut node = build_node(
            &element,
            cached,
            wanted.to_string(),
            parent_key.as_deref(),
            &frame,
        );
        let offscreen = element_bool(
            &element,
            cached,
            IUIAutomationElement::CachedIsOffscreen,
            IUIAutomationElement::CurrentIsOffscreen,
        );
        if offscreen {
            let scroll: windows::core::Result<IUIAutomationScrollItemPattern> = element
                .GetCurrentPatternAs(windows::Win32::UI::Accessibility::UIA_ScrollItemPatternId);
            if let Ok(pattern) = scroll {
                if pattern.ScrollIntoView().is_ok() {
                    sleep(Duration::from_millis(60));
                    cached = false;
                    node = build_node(
                        &element,
                        cached,
                        wanted.to_string(),
                        parent_key.as_deref(),
                        &frame,
                    );
                }
            }
        }
        let rect = element_rect(&element, false);
        let mut screen_point: Option<POINT> = None;
        let mut clickable = POINT::default();
        if let Ok(found) = element.GetClickablePoint(&mut clickable) {
            if found.as_bool() {
                screen_point = Some(clickable);
            }
        }
        if screen_point.is_none() {
            let left = rect.left.max(frame.left);
            let top = rect.top.max(frame.top);
            let right = rect.right.min(frame.right);
            let bottom = rect.bottom.min(frame.bottom);
            let point = if right > left && bottom > top {
                POINT {
                    x: left + (right - left) / 2,
                    y: top + (bottom - top) / 2,
                }
            } else {
                POINT {
                    x: rect.left + (rect.right - rect.left) / 2,
                    y: rect.top + (rect.bottom - rect.top) / 2,
                }
            };
            screen_point = Some(point);
        }
        let point = screen_point.unwrap_or_default();
        let relative = json!({ "x": point.x - frame.left, "y": point.y - frame.top });
        let window_root = win::root_at(point) == target.window;
        let mut reachable = false;
        if window_root {
            let own = std::process::id() as i32;
            let hit = automation.ElementFromPoint(point).and_then(|hit| {
                if hit.CurrentProcessId().is_ok_and(|pid| pid == own) {
                    crate::cursor::without(|| automation.ElementFromPoint(point))
                } else {
                    Ok(hit)
                }
            });
            if let Ok(hit) = hit {
                if is_same(&hit, &element, wanted) {
                    reachable = true;
                } else {
                    let mut current = hit;
                    for _ in 0..128 {
                        match walker.GetParentElement(&current) {
                            Ok(parent) => {
                                if is_same(&parent, &element, wanted) {
                                    reachable = true;
                                    break;
                                }
                                current = parent;
                            }
                            Err(_) => break,
                        }
                    }
                }
            }
        }
        if let Some(object) = node.as_object_mut() {
            object.insert("at".to_string(), relative);
            object.insert("reachable".to_string(), json!(reachable));
        }
        Ok(node)
    }
}
