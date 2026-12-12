"""Procedural, asset-free sound effects for the standalone hologram lab."""

from __future__ import annotations

import math

import numpy as np
import pygame


class AudioSynth:
    """Generate short stereo tones and effects on demand with Pygame."""

    def __init__(self, sample_rate: int = 44_100, buffer_size: int = 512) -> None:
        if sample_rate < 8_000 or buffer_size < 64:
            raise ValueError("Audio sample rate or buffer size is too small.")
        self.sample_rate = sample_rate
        self.buffer_size = buffer_size
        self._started = False
        self._owns_mixer = False
        self._active_sounds: list[pygame.mixer.Sound] = []
        self._orbital_channel: pygame.mixer.Channel | None = None

    def start(self) -> None:
        """Initialize the stereo mixer explicitly; raise if the audio device fails."""
        if self._started:
            return
        current_mixer = pygame.mixer.get_init()
        if current_mixer is None:
            pygame.mixer.init(
                frequency=self.sample_rate,
                size=-16,
                channels=2,
                buffer=self.buffer_size,
            )
            self._owns_mixer = True
        elif current_mixer != (self.sample_rate, -16, 2):
            raise RuntimeError(
                "Pygame mixer is already initialized with an incompatible audio format."
            )
        pygame.mixer.set_num_channels(8)
        self._started = True

    def play_orbital_hum(
        self,
        frequency_hz: float = 110.0,
        volume: float = 0.12,
        pan: float = 0.0,
        duration_seconds: float = 1.6,
        loop: bool = True,
    ) -> pygame.mixer.Channel:
        """Play a soft harmonic drone; repeated calls replace the previous hum."""
        self._require_started()
        self._validate_tone(frequency_hz, volume, pan, duration_seconds)
        time_axis = self._time_axis(duration_seconds)
        modulation = 1.0 + 0.12 * np.sin(2 * math.pi * 0.28 * time_axis)
        signal = (
            0.62 * np.sin(2 * math.pi * frequency_hz * time_axis)
            + 0.25 * np.sin(2 * math.pi * frequency_hz * 2.01 * time_axis + 0.4)
            + 0.13 * np.sin(2 * math.pi * frequency_hz * 3.02 * time_axis + 0.8)
        ) * modulation
        sound = self._make_sound(signal, volume, pan, loop)
        if self._orbital_channel is not None:
            self._orbital_channel.stop()
        self._orbital_channel = self._play(sound, loops=-1 if loop else 0)
        return self._orbital_channel

    def play_accelerator_sweep(
        self,
        start_frequency_hz: float = 90.0,
        end_frequency_hz: float = 880.0,
        duration_seconds: float = 0.8,
        volume: float = 0.22,
        pan: float = 0.0,
    ) -> pygame.mixer.Channel:
        """Play a rising charge sweep with a short release envelope."""
        self._require_started()
        self._validate_tone(start_frequency_hz, volume, pan, duration_seconds)
        if not math.isfinite(end_frequency_hz) or end_frequency_hz <= 0:
            raise ValueError("End frequency must be a positive finite value.")
        time_axis = self._time_axis(duration_seconds)
        sweep_rate = (end_frequency_hz - start_frequency_hz) / duration_seconds
        phase = 2 * math.pi * (
            start_frequency_hz * time_axis + 0.5 * sweep_rate * time_axis**2
        )
        signal = 0.8 * np.sin(phase) + 0.2 * np.sin(phase * 2.0)
        return self._play(self._make_sound(signal, volume, pan, loop=False))

    def play_fission_shockwave(
        self,
        duration_seconds: float = 1.4,
        volume: float = 0.28,
        pan: float = 0.0,
    ) -> pygame.mixer.Channel:
        """Play an original low-frequency pulse with a fast-decaying envelope."""
        self._require_started()
        self._validate_tone(80.0, volume, pan, duration_seconds)
        time_axis = self._time_axis(duration_seconds)
        sweep_frequency = 105.0 * np.exp(-2.2 * time_axis)
        phase = 2 * math.pi * np.cumsum(sweep_frequency) / self.sample_rate
        envelope = np.exp(-3.4 * time_axis) * np.minimum(1.0, time_axis * 50.0)
        signal = envelope * (
            0.8 * np.sin(phase)
            + 0.28 * np.sin(phase * 2.0 + 0.2)
            + 0.12 * np.sin(phase * 3.0 + 0.6)
        )
        return self._play(self._make_sound(signal, volume, pan, loop=False))

    def stop_orbital_hum(self) -> None:
        if self._orbital_channel is not None:
            self._orbital_channel.stop()
            self._orbital_channel = None

    def close(self) -> None:
        if not self._started:
            return
        self.stop_orbital_hum()
        for sound in self._active_sounds:
            sound.stop()
        self._active_sounds.clear()
        if self._owns_mixer:
            pygame.mixer.quit()
        self._started = False
        self._owns_mixer = False

    def __enter__(self) -> AudioSynth:
        self.start()
        return self

    def __exit__(self, exc_type: object, exc_value: object, traceback: object) -> None:
        self.close()

    def _time_axis(self, duration_seconds: float) -> np.ndarray:
        sample_count = max(1, int(round(duration_seconds * self.sample_rate)))
        return np.arange(sample_count, dtype=np.float64) / self.sample_rate

    def _make_sound(
        self,
        signal: np.ndarray,
        volume: float,
        pan: float,
        loop: bool,
    ) -> pygame.mixer.Sound:
        signal = np.clip(signal, -1.0, 1.0)
        fade_seconds = min(0.035, len(signal) / self.sample_rate / 4)
        fade_samples = max(1, int(fade_seconds * self.sample_rate))
        envelope = np.ones(len(signal), dtype=np.float64)
        envelope[:fade_samples] = np.linspace(0.0, 1.0, fade_samples)
        if not loop:
            envelope[-fade_samples:] = np.minimum(
                envelope[-fade_samples:],
                np.linspace(1.0, 0.0, fade_samples),
            )
        signal = signal * envelope * volume
        angle = (pan + 1.0) * math.pi / 4
        left_gain = math.cos(angle)
        right_gain = math.sin(angle)
        stereo = np.column_stack((signal * left_gain, signal * right_gain))
        samples = np.rint(stereo * 32767).astype(np.int16)
        return pygame.sndarray.make_sound(np.ascontiguousarray(samples))

    def _play(
        self,
        sound: pygame.mixer.Sound,
        loops: int = 0,
    ) -> pygame.mixer.Channel:
        channel = sound.play(loops=loops)
        if channel is None:
            raise RuntimeError("No free Pygame channel is available for this sound.")
        self._active_sounds = [
            active for active in self._active_sounds if active.get_num_channels() > 0
        ]
        self._active_sounds.append(sound)
        return channel

    def _require_started(self) -> None:
        if not self._started:
            raise RuntimeError("Call AudioSynth.start() before playing audio.")

    @staticmethod
    def _validate_tone(
        frequency_hz: float,
        volume: float,
        pan: float,
        duration_seconds: float,
    ) -> None:
        values = (frequency_hz, volume, pan, duration_seconds)
        if not all(math.isfinite(value) for value in values):
            raise ValueError("Audio parameters must be finite.")
        if frequency_hz <= 0 or duration_seconds <= 0:
            raise ValueError("Frequency and duration must be positive.")
        if not 0.0 <= volume <= 1.0:
            raise ValueError("Volume must be between zero and one.")
        if not -1.0 <= pan <= 1.0:
            raise ValueError("Pan must be between -1 (left) and 1 (right).")
