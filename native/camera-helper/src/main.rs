use std::io::{self, Write};

use ghosthands_camera_helper::backend::{backend_label, detect_backend, ActiveCamera, BackendKind};
use ghosthands_camera_helper::protocol::{
    error_line, started_line, stopped_line, Control, Incoming, MessageReader,
};
use ghosthands_camera_helper::registration;
use ghosthands_camera_helper::ring::RingLayout;

fn write_stdout(bytes: &[u8]) -> Result<(), String> {
    let mut stdout = io::stdout().lock();
    stdout
        .write_all(bytes)
        .and_then(|_| stdout.flush())
        .map_err(|error| format!("Could not write to Ghosthands: {error}"))
}

struct HelperArgs {
    backend: Option<BackendKind>,
    name: Option<String>,
}

fn parse_helper_args(args: &[String]) -> Result<HelperArgs, String> {
    let mut backend: Option<BackendKind> = None;
    let mut name: Option<String> = None;
    let mut index = 0;
    while index < args.len() {
        match args[index].as_str() {
            "--backend" => {
                index += 1;
                let value = args
                    .get(index)
                    .ok_or_else(|| "--backend needs mf or directshow.".to_string())?;
                backend = Some(match value.as_str() {
                    "mf" => BackendKind::Mf,
                    "directshow" => BackendKind::DirectShow,
                    other => {
                        return Err(format!(
                            "Unknown backend \"{other}\". Use --backend mf or --backend directshow."
                        ))
                    }
                });
            }
            "--name" => {
                index += 1;
                let value = args
                    .get(index)
                    .ok_or_else(|| "--name needs a friendly name.".to_string())?;
                if value.trim().is_empty() {
                    return Err("--name needs a friendly name.".to_string());
                }
                name = Some(value.clone());
            }
            other => {
                return Err(format!(
                    "Unknown argument \"{other}\". Use --backend mf, --backend directshow, --name, register or unregister."
                ))
            }
        }
        index += 1;
    }
    Ok(HelperArgs { backend, name })
}

fn print_usage() {
    eprintln!("ghosthands-camera-helper");
    eprintln!("  --backend mf|directshow   speak the camera helper protocol on stdin/stdout");
    eprintln!("  --name <friendly name>    virtual camera name other apps see (default: Ghosthands Camera)");
    eprintln!("  register [--name <name>]  register the virtual camera DLLs (needs administrator rights)");
    eprintln!("  unregister                remove the virtual camera registrations (needs administrator rights)");
}

fn run_protocol(kind: BackendKind, friendly_name: Option<String>) -> Result<(), String> {
    eprintln!("camera helper using the {} backend", backend_label(kind));
    let stdin = io::stdin();
    let mut reader = MessageReader::new(stdin.lock());
    let mut active: Option<ActiveCamera> = None;

    loop {
        let expected = active.as_ref().map(ActiveCamera::frame_len);
        match reader.read_message(expected) {
            Ok(None) => break,
            Ok(Some(Incoming::Control(Control::Start { width, height, fps }))) => {
                if active.is_some() {
                    write_stdout(&error_line("The virtual camera is already started."))?;
                    continue;
                }
                let started = RingLayout::new(width, height, fps)
                    .and_then(|layout| ActiveCamera::start(kind, layout, friendly_name.as_deref()));
                match started {
                    Ok(camera) => {
                        active = Some(camera);
                        eprintln!("camera helper started the virtual camera at {width} x {height}, {fps} fps");
                        write_stdout(&started_line())?;
                    }
                    Err(message) => {
                        eprintln!("camera helper could not start: {message}");
                        write_stdout(&error_line(&message))?;
                    }
                }
            }
            Ok(Some(Incoming::Control(Control::Stop))) => {
                if let Some(mut camera) = active.take() {
                    camera.shutdown();
                    eprintln!("camera helper stopped the virtual camera");
                }
                write_stdout(&stopped_line())?;
            }
            Ok(Some(Incoming::Control(Control::Ignored(kind)))) => {
                eprintln!("camera helper ignored control type {kind}");
            }
            Ok(Some(Incoming::Frame(frame))) => {
                let Some(camera) = active.as_mut() else {
                    write_stdout(&error_line("A frame arrived before the camera was started."))?;
                    continue;
                };
                if let Err(message) = camera.push_frame(&frame) {
                    eprintln!("camera helper frame error: {message}");
                    if let Some(mut stopped) = active.take() {
                        stopped.shutdown();
                    }
                    write_stdout(&error_line(&message))?;
                }
            }
            Err(message) => {
                eprintln!("camera helper protocol error: {message}");
                let _ = write_stdout(&error_line(&message));
                if let Some(mut camera) = active.take() {
                    camera.shutdown();
                }
                return Err(message);
            }
        }
    }

    if let Some(mut camera) = active.take() {
        camera.shutdown();
    }
    Ok(())
}

fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("register") => {
            let mut name = registration::FRIENDLY_NAME.to_string();
            match &args[1..] {
                [] => {}
                [flag, value] if flag == "--name" => {
                    if value.trim().is_empty() {
                        return Err("--name needs a friendly name.".to_string());
                    }
                    name = value.clone();
                }
                _ => return Err("register takes no arguments or --name <friendly name>.".to_string()),
            }
            let dll = registration::dll_path_next_to_executable()?;
            if !std::path::Path::new(&dll).exists() {
                return Err(format!(
                    "The camera helper DLL was not found at {dll}. Build native/camera-helper or reinstall Ghosthands."
                ));
            }
            registration::register_server(&dll, &name)?;
            eprintln!("Registered the Ghosthands virtual camera from {dll} as \"{name}\".");
            Ok(())
        }
        Some("unregister") => {
            if args.len() != 1 {
                return Err("unregister takes no arguments.".to_string());
            }
            registration::unregister_server()?;
            eprintln!("Removed the Ghosthands virtual camera registrations.");
            Ok(())
        }
        Some("--help") | Some("-h") => {
            print_usage();
            Ok(())
        }
        _ => {
            let parsed = parse_helper_args(&args)?;
            let kind = parsed.backend.unwrap_or_else(detect_backend);
            run_protocol(kind, parsed.name)
        }
    }
}

fn main() {
    if let Err(message) = run() {
        eprintln!("ghosthands-camera-helper: {message}");
        std::process::exit(1);
    }
}
