use std::io::{self, Write};

use ghosthands_camera_helper::backend::ActiveCamera;
use ghosthands_camera_helper::protocol::{
    error_line, started_line, stopped_line, Control, FrameRule, Incoming, MessageReader,
};
use ghosthands_camera_helper::registration;

fn write_stdout(bytes: &[u8]) -> Result<(), String> {
    let mut stdout = io::stdout().lock();
    stdout
        .write_all(bytes)
        .and_then(|_| stdout.flush())
        .map_err(|error| format!("Could not write to Ghosthands: {error}"))
}

/// Accepts `--backend directshow`, the only camera kind, so the start command names it.
fn check_helper_args(args: &[String]) -> Result<(), String> {
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        [] | ["--backend", "directshow"] => Ok(()),
        other => Err(format!(
            "Unknown arguments \"{}\". Use --backend directshow, register or unregister.",
            other.join(" ")
        )),
    }
}

fn print_usage() {
    eprintln!("ghosthands-camera-helper");
    eprintln!("  --backend directshow      speak the camera helper protocol on stdin/stdout");
    eprintln!("  register [--name <name>]  add the virtual camera for your Windows account");
    eprintln!("  unregister                remove the virtual camera");
}

fn run_protocol() -> Result<(), String> {
    let stdin = io::stdin();
    let mut reader = MessageReader::new(stdin.lock());
    let mut active: Option<ActiveCamera> = None;

    loop {
        let rule = active.as_ref().map_or(FrameRule::None, ActiveCamera::frame_rule);
        match reader.read_message(rule) {
            Ok(None) => break,
            Ok(Some(Incoming::Control(Control::Start { width, height, fps, format }))) => {
                if active.is_some() {
                    write_stdout(&error_line("The virtual camera is already started."))?;
                    continue;
                }
                let started = ActiveCamera::start(width, height, fps, format);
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
                if active.take().is_some() {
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
                    active = None;
                    write_stdout(&error_line(&message))?;
                }
            }
            Err(message) => {
                eprintln!("camera helper protocol error: {message}");
                let _ = write_stdout(&error_line(&message));
                return Err(message);
            }
        }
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
            check_helper_args(&args)?;
            run_protocol()
        }
    }
}

fn main() {
    if let Err(message) = run() {
        eprintln!("ghosthands-camera-helper: {message}");
        std::process::exit(1);
    }
}
