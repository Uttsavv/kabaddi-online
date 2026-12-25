//! Everything drawn by hand: faces, jersey numbers, boards and floor lettering, painted on 2D canvases.

use super::device::Result;
use crate::looks::{Beard, KITS, Look, look_of};
use saans_play::athlete_of;
use saans_rules::Side;
use std::f64::consts::TAU;
use wasm_bindgen::JsCast;
use web_sys::{CanvasRenderingContext2d as Ctx, Document, HtmlCanvasElement};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mood {
    Calm = 0,
    Focus = 1,
    Shout = 2,
    Shock = 3,
}

const MOODS: [Mood; 4] = [Mood::Calm, Mood::Focus, Mood::Shout, Mood::Shock];

fn css(hex: u32) -> String {
    format!("#{hex:06x}")
}

fn dim(hex: u32, by: f64) -> String {
    let part = |shift: u32| (f64::from((hex >> shift) & 0xff) * by).min(255.0) as u32;
    format!("#{:02x}{:02x}{:02x}", part(16), part(8), part(0))
}

pub fn canvas(document: &Document, width: u32, height: u32) -> Result<(HtmlCanvasElement, Ctx)> {
    let canvas: HtmlCanvasElement = document.create_element("canvas")?.dyn_into()?;
    canvas.set_width(width);
    canvas.set_height(height);
    let ctx: Ctx = canvas
        .get_context("2d")?
        .ok_or("no 2d context")?
        .dyn_into()?;
    Ok((canvas, ctx))
}

fn path(ctx: &Ctx, start: (f64, f64), curves: &[[f64; 6]]) {
    ctx.begin_path();
    ctx.move_to(start.0, start.1);
    for c in curves {
        ctx.bezier_curve_to(c[0], c[1], c[2], c[3], c[4], c[5]);
    }
}

fn fill(ctx: &Ctx, color: &str, start: (f64, f64), curves: &[[f64; 6]]) {
    path(ctx, start, curves);
    ctx.set_fill_style_str(color);
    ctx.fill();
}

fn stroke(ctx: &Ctx, color: &str, width: f64, start: (f64, f64), curves: &[[f64; 6]]) {
    path(ctx, start, curves);
    ctx.set_stroke_style_str(color);
    ctx.set_line_width(width);
    ctx.set_line_cap("round");
    ctx.stroke();
}

const INK: &str = "#120d14";

struct Expression {
    open: f64,
    iris: f64,
    brow_in: f64,
    brow_out: f64,
}

fn expression(mood: Mood) -> Expression {
    let e = |open, iris, brow_in, brow_out| Expression {
        open,
        iris,
        brow_in,
        brow_out,
    };
    match mood {
        Mood::Calm => e(5.2, 5.0, 27.5, 25.5),
        Mood::Focus => e(4.3, 4.4, 31.5, 25.0),
        Mood::Shout => e(6.4, 3.7, 31.5, 22.0),
        Mood::Shock => e(8.0, 3.0, 23.0, 24.0),
    }
}

/// One eye in face units (0..100 across), drawn for the right of the picture and mirrored for the left.
fn eye(ctx: &Ctx, look: &Look, mood: Mood) -> Result<()> {
    let e = expression(mood);
    let open = e.open * f64::from(look.eye);
    let (inner, outer, y) = (9.5, 29.5, 39.5);
    let mid = (inner + outer) / 2.0;
    let white = [
        [
            inner + 2.0,
            y - open,
            mid + 1.0,
            y - open * 1.35,
            outer,
            y - 2.2,
        ],
        [
            outer - 1.5,
            y + open * 0.55,
            mid,
            y + open * 0.95,
            inner + 3.0,
            y + open * 0.55,
        ],
        [
            inner + 1.5,
            y + open * 0.4,
            inner + 0.5,
            y + 1.8,
            inner,
            y + 1.0,
        ],
    ];
    ctx.save();
    path(ctx, (inner, y + 1.0), &white);
    ctx.set_fill_style_str("#fbf7f0");
    ctx.fill();
    ctx.clip();
    let (cx, cy, r) = (mid - 0.8, y - open * 0.12, e.iris);
    ctx.set_fill_style_str("rgba(70,50,90,.32)");
    ctx.fill_rect(inner - 2.0, y - open * 1.5, 26.0, open * 0.72);
    for (radius, color) in [
        (r + 0.7, INK.to_owned()),
        (r, dim(look.iris, 0.62)),
        (r * 0.45, INK.to_owned()),
    ] {
        ctx.begin_path();
        ctx.ellipse(cx, cy, radius * 0.88, radius * 1.08, 0.0, 0.0, TAU)?;
        ctx.set_fill_style_str(&color);
        ctx.fill();
    }
    ctx.begin_path();
    ctx.ellipse(cx, cy + r * 0.62, r * 0.55, r * 0.34, 0.0, 0.0, TAU)?;
    ctx.set_fill_style_str(&dim(look.iris, 1.5));
    ctx.fill();
    ctx.begin_path();
    ctx.ellipse(
        cx - r * 0.36,
        cy - r * 0.42,
        r * 0.30,
        r * 0.34,
        0.0,
        0.0,
        TAU,
    )?;
    ctx.set_fill_style_str("#ffffff");
    ctx.fill();
    ctx.restore();

    fill(
        ctx,
        INK,
        (inner - 0.8, y + 1.6),
        &[
            [
                inner + 1.6,
                y - open * 1.12,
                mid + 1.0,
                y - open * 1.55,
                outer + 2.6,
                y - 4.0,
            ],
            [
                outer + 1.4,
                y - 2.2,
                outer + 0.8,
                y - 1.0,
                outer + 0.2,
                y + 0.6,
            ],
            [
                outer - 1.4,
                y - open * 0.72,
                mid + 1.0,
                y - open * 1.08,
                inner - 0.8,
                y + 1.6,
            ],
        ],
    );
    stroke(
        ctx,
        "rgba(18,13,20,.75)",
        0.7,
        (inner + 5.0, y + open * 0.68),
        &[[
            mid,
            y + open * 0.98,
            outer - 5.0,
            y + open * 0.7,
            outer - 1.6,
            y + 1.2,
        ]],
    );
    let crease = y - open * 1.55 - 1.4;
    stroke(
        ctx,
        "rgba(60,25,25,.55)",
        0.6,
        (inner + 5.0, crease + 1.6),
        &[[
            mid,
            crease - 0.6,
            outer - 4.0,
            crease - 0.4,
            outer - 0.5,
            crease + 1.4,
        ]],
    );
    let thick = 2.3 * f64::from(look.brow);
    let (bi, bo) = (e.brow_in, e.brow_out);
    fill(
        ctx,
        &dim(look.hair, 0.75),
        (inner - 2.0, bi - thick * 0.4),
        &[
            [
                inner + 6.0,
                bi - thick * 1.1 - 1.5,
                mid + 4.0,
                bo - thick - 1.0,
                outer + 3.5,
                bo + 1.5,
            ],
            [
                mid + 4.0,
                bo + 0.8,
                inner + 6.0,
                bi + thick * 0.5,
                inner - 1.4,
                bi + thick,
            ],
            [
                inner - 2.2,
                bi + thick * 0.5,
                inner - 2.4,
                bi,
                inner - 2.0,
                bi - thick * 0.4,
            ],
        ],
    );
    Ok(())
}

fn mouth(ctx: &Ctx, mood: Mood) {
    match mood {
        Mood::Calm => {
            stroke(
                ctx,
                INK,
                1.0,
                (41.0, 73.0),
                &[[46.0, 74.2, 54.0, 74.2, 60.0, 72.2]],
            );
            stroke(
                ctx,
                "rgba(60,25,25,.5)",
                0.7,
                (47.0, 77.5),
                &[[49.0, 78.2, 51.0, 78.2, 53.0, 77.5]],
            );
        }
        Mood::Focus => {
            let lips = [
                [44.0, 69.0, 56.0, 69.0, 63.0, 70.0],
                [62.0, 76.5, 56.0, 78.0, 50.0, 78.0],
                [44.0, 78.0, 38.0, 76.5, 37.0, 70.5],
            ];
            fill(ctx, INK, (37.0, 70.5), &lips);
            ctx.save();
            path(ctx, (37.0, 70.5), &lips);
            ctx.clip();
            ctx.set_fill_style_str("#fbf8f2");
            ctx.fill_rect(36.0, 70.6, 28.0, 6.4);
            stroke(
                ctx,
                INK,
                0.6,
                (37.0, 73.6),
                &[[45.0, 74.4, 55.0, 74.4, 63.0, 73.4]],
            );
            for x in [42.0, 46.0, 50.0, 54.0, 58.0] {
                stroke(
                    ctx,
                    "rgba(18,13,20,.35)",
                    0.4,
                    (x, 70.0),
                    &[[x, 72.0, x, 75.0, x, 77.0]],
                );
            }
            ctx.restore();
        }
        Mood::Shout | Mood::Shock => {
            let (top, low, half) = if mood == Mood::Shout {
                (67.0, 86.0, 13.0)
            } else {
                (71.0, 80.0, 6.5)
            };
            let l = 50.0 - half;
            let r = 50.0 + half;
            let lips = [
                [l + 5.0, top - 1.5, r - 5.0, top - 1.5, r, top + 1.0],
                [r + 0.5, low - 5.0, r - 5.0, low, 50.0, low],
                [l + 5.0, low, l - 0.5, low - 5.0, l, top + 1.0],
            ];
            path(ctx, (l, top + 1.0), &lips);
            ctx.set_fill_style_str("#4a1018");
            ctx.fill();
            ctx.save();
            ctx.clip();
            ctx.set_fill_style_str("#c4525a");
            ctx.begin_path();
            if ctx
                .ellipse(50.0, low, half * 0.7, 5.5, 0.0, 0.0, TAU)
                .is_ok()
            {
                ctx.fill();
            }
            if mood == Mood::Shout {
                ctx.set_fill_style_str("#fbf8f2");
                ctx.fill_rect(l, top - 2.0, half * 2.0, 5.4);
            }
            ctx.restore();
            stroke(ctx, INK, 1.2, (l, top + 1.0), &lips);
        }
    }
}

fn face(ctx: &Ctx, look: &Look, mood: Mood) -> Result<()> {
    let shadow = dim(look.skin, 0.62);
    for mirror in [1.0, -1.0] {
        ctx.save();
        ctx.translate(50.0, 0.0)?;
        ctx.scale(mirror, 1.0)?;
        eye(ctx, look, mood)?;
        if mood != Mood::Calm {
            stroke(
                ctx,
                &shadow,
                0.8,
                (11.0, 58.0),
                &[[13.0, 62.0, 15.5, 65.0, 17.0, 69.0]],
            );
        }
        ctx.restore();
    }
    fill(
        ctx,
        &shadow,
        (50.8, 47.0),
        &[
            [52.0, 51.0, 54.5, 55.0, 54.2, 57.0],
            [53.0, 58.6, 50.5, 58.4, 48.6, 57.8],
            [51.0, 55.0, 50.6, 51.0, 50.8, 47.0],
        ],
    );
    stroke(
        ctx,
        INK,
        0.8,
        (47.6, 57.4),
        &[[49.0, 58.9, 52.0, 58.9, 54.2, 57.2]],
    );
    let hair = dim(look.hair, 0.8);
    match look.beard {
        Beard::Clean => {}
        Beard::Moustache | Beard::Full => {
            for s in [1.0, -1.0] {
                fill(
                    ctx,
                    &hair,
                    (50.0, 63.0),
                    &[
                        [
                            50.0 + 5.0 * s,
                            60.5,
                            50.0 + 12.0 * s,
                            63.0,
                            50.0 + 18.0 * s,
                            69.0,
                        ],
                        [50.0 + 12.0 * s, 67.6, 50.0 + 6.0 * s, 67.8, 50.0, 66.8],
                    ],
                );
            }
        }
        Beard::Stubble => {
            ctx.set_global_alpha(0.16);
            fill(
                ctx,
                &hair,
                (14.0, 60.0),
                &[
                    [24.0, 68.0, 34.0, 62.0, 50.0, 61.0],
                    [66.0, 62.0, 76.0, 68.0, 86.0, 60.0],
                    [84.0, 90.0, 66.0, 100.0, 50.0, 100.0],
                    [34.0, 100.0, 16.0, 90.0, 14.0, 60.0],
                ],
            );
            ctx.set_global_alpha(1.0);
        }
    }
    mouth(ctx, mood);
    if look.beard == Beard::Full {
        fill(
            ctx,
            &hair,
            (8.0, 52.0),
            &[
                [16.0, 74.0, 28.0, 80.0, 36.0, 82.0],
                [44.0, 86.5, 56.0, 86.5, 64.0, 82.0],
                [72.0, 80.0, 84.0, 74.0, 92.0, 52.0],
                [92.0, 84.0, 74.0, 102.0, 50.0, 102.0],
                [26.0, 102.0, 8.0, 84.0, 8.0, 52.0],
            ],
        );
    }
    Ok(())
}

/// Three columns by two rows: the four moods, then the chest and back prints.
pub fn athlete_atlas(
    document: &Document,
    side: Side,
    player: usize,
    tile: u32,
) -> Result<HtmlCanvasElement> {
    let (canvas, ctx) = canvas(document, tile * 3, tile * 2)?;
    let look = look_of(side, player);
    let athlete = athlete_of(side, player);
    let trim = css(KITS[side.index()].trim);
    let unit = f64::from(tile) / 100.0;
    let cell = |column: u32, row: u32| -> Result<()> {
        ctx.save();
        ctx.scale(unit, unit)?;
        ctx.translate(f64::from(column) * 100.0, f64::from(row) * 100.0)?;
        ctx.begin_path();
        ctx.rect(0.0, 0.0, 100.0, 100.0);
        ctx.clip();
        Ok(())
    };
    for mood in MOODS {
        let i = mood as u32;
        cell(i % 3, i / 3)?;
        face(&ctx, look, mood)?;
        ctx.restore();
    }
    ctx.set_text_align("center");
    ctx.set_text_baseline("middle");
    cell(1, 1)?;
    ctx.set_fill_style_str(&trim);
    ctx.set_font("800 46px 'Saira Extra Condensed'");
    ctx.fill_text(&athlete.number.to_string(), 50.0, 48.0)?;
    ctx.restore();
    cell(2, 1)?;
    ctx.set_fill_style_str(&trim);
    ctx.set_font("800 15px 'Saira Extra Condensed'");
    let family = athlete.name.rsplit(' ').next().unwrap_or(athlete.name);
    ctx.fill_text(&family.to_uppercase(), 50.0, 20.0)?;
    ctx.set_font("800 62px 'Saira Extra Condensed'");
    ctx.fill_text(&athlete.number.to_string(), 50.0, 58.0)?;
    ctx.restore();
    Ok(canvas)
}

pub fn boards(document: &Document) -> Result<HtmlCanvasElement> {
    let (canvas, ctx) = canvas(document, 2048, 128)?;
    ctx.set_text_baseline("middle");
    ctx.set_fill_style_str("#ffffff");
    let words = [
        ("एक साँस", 92.0, "'Yatra One'"),
        ("ONE BREATH", 84.0, "'Saira Extra Condensed'"),
        ("कबड्डी कबड्डी", 92.0, "'Yatra One'"),
        ("CROSS THE LINE", 84.0, "'Saira Extra Condensed'"),
    ];
    for (i, (word, size, font)) in words.iter().enumerate() {
        ctx.set_font(&format!("800 {size}px {font}"));
        ctx.set_text_align("center");
        ctx.fill_text(word, 256.0 + 512.0 * i as f64, 68.0)?;
    }
    Ok(canvas)
}

pub fn floor_sign(document: &Document) -> Result<HtmlCanvasElement> {
    let (canvas, ctx) = canvas(document, 1024, 320)?;
    ctx.set_text_align("center");
    ctx.set_text_baseline("middle");
    ctx.set_fill_style_str("#ffffff");
    ctx.set_font("250px 'Yatra One'");
    ctx.fill_text("कबड्डी", 512.0, 178.0)?;
    Ok(canvas)
}
