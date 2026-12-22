fn main() {
    let mut out = String::new();
    super_sim::abi::typescript(&mut out).expect("writing to a string");
    print!("{out}");
}
