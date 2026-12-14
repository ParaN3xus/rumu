//! `RUMU_LOGIN_SHELL_ENV=1`: adopt the environment of the user's login shell.
//!
//! launchd and systemd start services with a minimal PATH, so the bash tool,
//! MCP servers and plugins would miss what the user installed (`~/.cargo/bin`,
//! nvm, Homebrew). As Zed does, rumu then runs the login shell once
//! (`$SHELL -l -i -c`), has it start `rumu __print-env` and takes that
//! environment over. The packaged services set the variable; started from a
//! terminal rumu already has this environment, so it is off by default.

use std::ffi::OsString;
use std::io::{Read, Write};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use process_wrap::std::{CommandWrap, ProcessSession};

pub const VAR: &str = "RUMU_LOGIN_SHELL_ENV";
/// The hidden argument the shell runs rumu with to print its environment.
pub const PRINT_ARG: &str = "__print-env";
/// Brackets the printed environment, so whatever the rc files print around
/// it is skipped. No variable holds a NUL, so no value can contain it.
const MARKER: &[u8] = b"\0rumu-env\0";
const TIMEOUT: Duration = Duration::from_secs(10);
/// Variables of the probing shell itself, not of the setup it sources.
const SKIP: &[&str] = &[
    "PWD", "OLDPWD", "SHLVL", "_", "TERM", "COLUMNS", "LINES", VAR,
];

/// The `__print-env` mode: the environment as `KEY=VALUE\0` between markers.
pub fn print() -> std::io::Result<()> {
    let mut out = MARKER.to_vec();
    for (key, value) in std::env::vars_os() {
        out.extend_from_slice(key.as_bytes());
        out.push(b'=');
        out.extend_from_slice(value.as_bytes());
        out.push(0);
    }
    out.extend_from_slice(MARKER);
    std::io::stdout().write_all(&out)
}

/// Import the login shell's environment when [`VAR`] is set: `None` when it
/// isn't, else a line for the log saying what happened.
///
/// Call it before any other thread could read the environment (before the
/// tokio runtime starts): it sets variables of this process.
pub fn import() -> Option<Result<String, String>> {
    std::env::var_os(VAR).filter(|v| !v.is_empty())?;
    let result = probe().map(|(shell, vars)| {
        let mut changed = 0;
        for (key, value) in vars {
            if SKIP.iter().any(|s| key == *s) || std::env::var_os(&key).as_ref() == Some(&value) {
                continue;
            }
            // SAFETY: called from `main` before the runtime starts; the only
            // other thread is the finished (or abandoned) pipe reader, which
            // doesn't touch the environment.
            unsafe { std::env::set_var(&key, &value) };
            changed += 1;
        }
        let path = std::env::var("PATH").unwrap_or_default();
        format!("took {changed} variables from the login shell {shell}; PATH={path}")
    });
    // Not passed on: a rumu started by the bash tool shouldn't probe again.
    // SAFETY: as above.
    unsafe { std::env::remove_var(VAR) };
    Some(result)
}

fn probe() -> Result<(String, Vec<(OsString, OsString)>), String> {
    let shell = std::env::var("SHELL")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if cfg!(target_os = "macos") {
                "/bin/zsh"
            } else {
                "/bin/sh"
            }
            .into()
        });
    let exe = std::env::current_exe().map_err(|e| format!("locating rumu: {e}"))?;
    let exe = exe
        .to_str()
        .ok_or_else(|| format!("{} is not UTF-8", exe.display()))?;
    let mut command = Command::new(&shell);
    command
        .args([
            "-l",
            "-i",
            "-c",
            &format!("exec {} {PRINT_ARG}", quote(exe)),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // A new session: the interactive shell can't take over a terminal rumu
    // runs in, and the kill below reaches whatever the rc files started.
    let mut wrap = CommandWrap::from(command);
    wrap.wrap(ProcessSession);
    let mut child = wrap.spawn().map_err(|e| format!("starting {shell}: {e}"))?;

    // Read until the closing marker rather than EOF: something the rc files
    // started in the background may hold the pipe open.
    let mut stdout = child.stdout().take().expect("stdout is piped");
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let (mut out, mut chunk) = (Vec::new(), [0u8; 8192]);
        while let Ok(n @ 1..) = stdout.read(&mut chunk) {
            out.extend_from_slice(&chunk[..n]);
            if parse(&out).is_some() {
                break;
            }
        }
        let _ = tx.send(out);
    });
    let out = rx.recv_timeout(TIMEOUT);
    let _ = child.start_kill();
    // Only the shell: the wrapper's own wait also waits for every descendant.
    let _ = child.inner_mut().wait();
    let out = out.map_err(|_| format!("{shell} printed no environment within {TIMEOUT:?}"))?;
    let vars =
        parse(&out).ok_or_else(|| format!("{shell} exited without printing the environment"))?;
    Ok((shell, vars))
}

/// The variables between the first two markers, if both arrived.
fn parse(out: &[u8]) -> Option<Vec<(OsString, OsString)>> {
    let find = |from: usize| {
        out.get(from..)?
            .windows(MARKER.len())
            .position(|w| w == MARKER)
            .map(|i| from + i)
    };
    let start = find(0)? + MARKER.len();
    let end = find(start)?;
    Some(
        out[start..end]
            .split(|&b| b == 0)
            .filter_map(|entry| {
                let eq = entry.iter().position(|&b| b == b'=')?;
                (eq > 0).then(|| {
                    (
                        OsString::from_vec(entry[..eq].to_vec()),
                        OsString::from_vec(entry[eq + 1..].to_vec()),
                    )
                })
            })
            .collect(),
    )
}

/// Single-quote for the shell; `'\''` also works in fish.
fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pairs(out: &[u8]) -> Option<Vec<(String, String)>> {
        parse(out).map(|v| {
            v.into_iter()
                .map(|(k, v)| (k.into_string().unwrap(), v.into_string().unwrap()))
                .collect()
        })
    }

    #[test]
    fn parse_skips_rc_output_and_keeps_multiline_values() {
        let out = b"Welcome!\n\0rumu-env\0PATH=/a:/b\0F=x\ny=z\0EMPTY=\0\0rumu-env\0bye\n";
        assert_eq!(
            pairs(out).unwrap(),
            [("PATH", "/a:/b"), ("F", "x\ny=z"), ("EMPTY", "")]
                .map(|(k, v)| (k.to_owned(), v.to_owned()))
        );
    }

    #[test]
    fn parse_waits_for_the_closing_marker() {
        assert_eq!(pairs(b"\0rumu-env\0PATH=/a\0"), None);
        assert_eq!(pairs(b"no marker at all"), None);
    }

    #[test]
    fn quote_survives_single_quotes() {
        assert_eq!(quote("/opt/it's/rumu"), r"'/opt/it'\''s/rumu'");
    }
}
