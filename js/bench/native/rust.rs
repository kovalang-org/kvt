use rio_vt::ansi::CursorShape;
use rio_vt::crosswords::{Crosswords, CrosswordsSize, pos::Column, square::Wide};
use rio_vt::event::{VoidListener, WindowId};
use rio_vt::performer::handler::Processor;
use std::io::Read;

fn feed(mut write: impl FnMut(&[u8])) {
    let mut file = std::fs::File::open(std::env::args().nth(3).unwrap()).unwrap();
    let mut buf = [0; 65536];
    loop {
        let n = file.read(&mut buf).unwrap();
        if n == 0 {
            break;
        }
        write(&buf[..n]);
    }
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let cols = args[1].parse().unwrap();
    let rows = args[2].parse().unwrap();
    let quiet = args.get(4).is_some_and(|s| s == "-q");
    if args[0].ends_with("wongtty") {
        let mut term = wongtty::Engine::new(cols as u16, rows as u16, 10000);
        feed(|b| {
            term.feed(b);
        });
        if !quiet {
            for y in 0..rows {
                println!("{}", term.row_text(y as i32).unwrap());
            }
        }
    } else {
        let size = CrosswordsSize::new(cols, rows);
        let mut term = Crosswords::new(
            size,
            CursorShape::Block,
            VoidListener,
            WindowId::from(0),
            0,
            10000,
        );
        let mut parser = Processor::default();
        feed(|b| parser.advance(&mut term, b));
        if !quiet {
            for row in term.visible_rows() {
                let mut line = String::new();
                for x in 0..cols {
                    let cell = row[Column(x)];
                    if cell.wide() != Wide::Spacer {
                        line.push(if cell.c() == '\0' { ' ' } else { cell.c() });
                        line.extend(row.marks().get(x));
                    }
                }
                println!("{}", line.trim_end());
            }
        }
    }
}
