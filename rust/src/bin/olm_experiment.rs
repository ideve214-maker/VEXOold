use std::io::{self, BufRead, Write};
fn main() {
    // Synthetic experiment only. Never pipe real devices or messages to this process.
    std::panic::set_hook(Box::new(|_| {}));
    let stdin=io::stdin();let mut stdout=io::stdout().lock();
    for line in stdin.lock().lines() {
        let Ok(line)=line else {break};
        if writeln!(stdout,"{}",vexo_olm_bridge::core::call(&line)).is_err() {break;}
        if stdout.flush().is_err(){break;}
    }
}
