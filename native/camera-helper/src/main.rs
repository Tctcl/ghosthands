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

fn parse_backend_arg(args: &[String]) -> Result<Option<BackendKind>, String> {
    match args {
        [] => Ok(None),
        [flag, value] if flag == "--backend" => match value.as_str() {
            "mf" => Ok(Some(BackendKind::Mf)),
            "directshow" => Ok(Some(BackendKind::DirectShow)),
            other => Err(format!(
                "Unknown backend \"{other}\". Use --backend mf or --backend directshow."
            )),
        },
        _ => Err("Unknown arguments. Use --backend mf, --backend directshow, register or unregister.".to_string()),
    }
}

fn print_usage() {
    eprintln!("ghosthands-camera-helper");
    eprintln!("  --backend mf|directshow   speak the camera helper protocol on stdin/stdout");
    eprintln!("  register                  register the virtual camera DLLs (needs administrator rights)");
    eprintln!("  unregister                remove the virtual camera registrations (needs administrator rights)");
}

fn run_protocol(kind: BackendKind) -> Result<(), String> {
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
                let started = RingLayout::new(width, height, fps).and_then(|layout| ActiveCamera::start(kind, layout));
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
            if args.len() != 1 {
                return Err("register takes no arguments.".to_string());
            }
            let dll = registration::dll_path_next_to_executable()?;
            if !std::path::Path::new(&dll).exists() {
                return Err(format!(
                    "The camera helper DLL was not found at {dll}. Build native/camera-helper or reinstall Ghosthands."
                ));
            }
            registration::register_server(&dll)?;
            eprintln!("Registered the Ghosthands virtual camera from {dll}.");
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
            let kind = parse_backend_arg(&args)?.unwrap_or_else(detect_backend);
            run_protocol(kind)
        }
    }
}

fn main() {
    if let Err(message) = run() {
        eprintln!("ghosthands-camera-helper: {message}");
        std::process::exit(1);
    }
}
