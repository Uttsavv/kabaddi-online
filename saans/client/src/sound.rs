//! Every sound is synthesised here once, then played from buffers.

use crate::gfx::device::Result;
use saans_play::Rng;
use std::f32::consts::TAU;
use web_sys::{AudioBuffer, AudioContext, AudioContextState, GainNode};

const RATE: f32 = 32_000.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sound {
    Deep,
    Rim,
    Whoosh,
    Slap,
    Slam,
    Shing,
    Whistle,
    Heart,
    Roar,
    Hush,
}

const SOUNDS: [Sound; 10] = [
    Sound::Deep,
    Sound::Rim,
    Sound::Whoosh,
    Sound::Slap,
    Sound::Slam,
    Sound::Shing,
    Sound::Whistle,
    Sound::Heart,
    Sound::Roar,
    Sound::Hush,
];

fn render(seconds: f32, mut voice: impl FnMut(f32) -> f32) -> Vec<f32> {
    (0..(seconds * RATE) as usize)
        .map(|i| {
            let t = i as f32 / RATE;
            let fade = ((seconds - t) * 60.0).min(1.0);
            (voice(t) * fade).tanh()
        })
        .collect()
}

fn drum(from: f32, to: f32, drop: f32, decay: f32) -> impl FnMut(f32) -> f32 {
    let mut phase = 0.0;
    move |t| {
        phase += (to + (from - to) * (-t * drop).exp()) / RATE;
        (phase * TAU).sin() * (-t * decay).exp()
    }
}

struct Noise {
    rng: Rng,
    low: f32,
    lower: f32,
}

impl Noise {
    fn new(seed: u32) -> Self {
        Noise {
            rng: Rng::new(seed),
            low: 0.0,
            lower: 0.0,
        }
    }

    fn band(&mut self, high: f32, low: f32) -> f32 {
        let white = self.rng.range(-1.0, 1.0);
        self.low += (white - self.low) * (1.0 - (-TAU * high / RATE).exp());
        self.lower += (self.low - self.lower) * (1.0 - (-TAU * low / RATE).exp());
        self.low - self.lower
    }
}

pub fn samples(sound: Sound) -> Vec<f32> {
    let mut noise = Noise::new(sound as u32 + 9);
    match sound {
        Sound::Deep => {
            let mut body = drum(150.0, 62.0, 28.0, 7.0);
            render(0.6, move |t| {
                body(t) * 1.3 + noise.band(1800.0, 300.0) * (-t * 70.0).exp()
            })
        }
        Sound::Rim => {
            let mut body = drum(420.0, 310.0, 40.0, 24.0);
            render(0.2, move |t| {
                body(t) * 0.7 + noise.band(6000.0, 1200.0) * (-t * 60.0).exp()
            })
        }
        Sound::Whoosh => render(0.45, move |t| {
            let swell = (t / 0.45 * std::f32::consts::PI).sin().powi(2);
            noise.band(700.0 + 2600.0 * swell, 250.0) * swell * 2.4
        }),
        Sound::Slap => {
            let mut body = drum(260.0, 120.0, 45.0, 20.0);
            render(0.35, move |t| {
                body(t) + noise.band(8000.0, 700.0) * (-t * 38.0).exp() * 2.6
            })
        }
        Sound::Slam => {
            let mut body = drum(120.0, 38.0, 16.0, 4.6);
            render(0.95, move |t| {
                body(t) * 1.6 + noise.band(900.0, 60.0) * (-t * 9.0).exp() * 2.4
            })
        }
        Sound::Shing => render(1.1, move |t| {
            let bell: f32 = [1870.0, 2793.0, 4111.0, 5530.0]
                .iter()
                .enumerate()
                .map(|(i, f)| (t * f * TAU).sin() * (-t * (3.0 + i as f32 * 1.8)).exp())
                .sum();
            bell * 0.16 + noise.band(9000.0, 3000.0) * (-t * 16.0).exp() * 0.7
        }),
        Sound::Whistle => render(0.55, move |t| {
            let trill = 1.0 + 0.018 * (t * 34.0 * TAU).sin();
            let gate = (t * 40.0).min(1.0) * ((0.55 - t) * 18.0).clamp(0.0, 1.0);
            ((t * 2650.0 * trill * TAU).sin() * 0.30 + noise.band(5000.0, 2200.0) * 0.25) * gate
        }),
        Sound::Heart => {
            let (mut a, mut b) = (drum(74.0, 44.0, 20.0, 13.0), drum(66.0, 40.0, 20.0, 15.0));
            render(0.5, move |t| {
                a(t) * 1.2 + if t > 0.17 { b(t - 0.17) } else { 0.0 }
            })
        }
        Sound::Roar => render(2.6, move |t| {
            let swell = (t * 5.0).min(1.0) * (-(t - 0.4).max(0.0) * 1.3).exp();
            let voices = 1.0 + 0.3 * (t * 7.3).sin() * (t * 3.1).cos();
            noise.band(1500.0, 380.0) * swell * voices * 2.6
        }),
        Sound::Hush => render(4.0, move |t| {
            let loops = (t * TAU / 4.0).sin();
            noise.band(700.0, 200.0) * (0.7 + 0.2 * loops * loops)
        }),
    }
}

pub struct Speaker {
    context: AudioContext,
    master: GainNode,
    buffers: Vec<AudioBuffer>,
}

impl Speaker {
    pub fn new() -> Result<Self> {
        let context = AudioContext::new()?;
        let master = context.create_gain()?;
        master.gain().set_value(0.55);
        master.connect_with_audio_node(&context.destination())?;
        let buffers = SOUNDS
            .iter()
            .map(|&sound| {
                let data = samples(sound);
                let length = u32::try_from(data.len()).unwrap_or(1);
                let buffer = context.create_buffer(1, length, RATE)?;
                buffer.copy_to_channel(&data, 0)?;
                Ok(buffer)
            })
            .collect::<Result<Vec<_>>>()?;
        let speaker = Speaker {
            context,
            master,
            buffers,
        };
        speaker.start(Sound::Hush, 0.10, 1.0, true)?;
        Ok(speaker)
    }

    fn start(&self, sound: Sound, volume: f32, pitch: f32, looped: bool) -> Result<()> {
        let source = self.context.create_buffer_source()?;
        let gain = self.context.create_gain()?;
        source.set_buffer(self.buffers.get(sound as usize));
        source.set_loop(looped);
        source.playback_rate().set_value(pitch);
        gain.gain().set_value(volume);
        source.connect_with_audio_node(&gain)?;
        gain.connect_with_audio_node(&self.master)?;
        source.start()
    }

    pub fn play(&self, sound: Sound, volume: f32, pitch: f32) {
        if self.context.state() == AudioContextState::Running {
            // A sound that cannot start is not worth stopping the match for.
            drop(self.start(sound, volume, pitch, false));
        }
    }

    pub fn wake(&self) {
        drop(self.context.resume());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_sound_is_audible_and_never_clips() {
        for sound in SOUNDS {
            let data = samples(sound);
            let peak = data.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
            assert!((0.05..=1.0).contains(&peak), "{sound:?} peaks at {peak}");
            assert!(data.iter().all(|s| s.is_finite()));
        }
    }
}
