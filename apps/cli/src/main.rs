use clap::Parser;

#[derive(Parser, Debug)]
#[command(
    name = "invoice-cli",
    about = "Invoice Agent headless CLI for testing & batch runs"
)]
struct Cli {
    /// Print workspace status
    #[arg(long)]
    status: bool,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _cli = Cli::parse();
    println!("invoice-cli scaffold ready. See docs/architecture.md for roadmap.");
    Ok(())
}
