"""Extra synthesized sound effects for render_html (numpy only, nothing to download).

The 13 original sounds live in render_html.effect() and are NOT touched. effect() asks this module
only for names it does not know. Every sound is soft (peak 0.2-0.5) and ends with a short fade.
"""
import numpy as np

SR = 44100
B = {}  # name -> (builder, peak)


def sound(name, peak=0.38):
    def register(fn):
        B[name] = (fn, peak)
        return fn
    return register


# ---- building blocks -------------------------------------------------------------------------
def _t(length):
    return np.arange(max(1, int(length * SR))) / SR


def unit(x):
    return x / max(float(np.max(np.abs(x))), 1e-9)


def sine(freq, length, decay=0.0, attack=0.004):
    t = _t(length)
    if np.ndim(freq):
        f = np.asarray(freq, float)
        if len(f) != len(t):
            f = np.interp(np.linspace(0, 1, len(t)), np.linspace(0, 1, len(f)), f)
        phase = 2 * np.pi * np.cumsum(f) / SR
    else:
        phase = 2 * np.pi * freq * t
    return np.sin(phase) * np.exp(-decay * t) * np.minimum(1.0, t / max(attack, 1e-4))


def sweep(f0, f1, length, decay=0.0, attack=0.01, expo=False):
    n = max(1, int(length * SR))
    f = np.geomspace(f0, f1, n) if expo else np.linspace(f0, f1, n)
    return sine(f, length, decay, attack)


def hits(freq, length, decay, harm=((1, 1.0),), attack=0.004):
    return sum(a * sine(freq * m, length, decay, attack) for m, a in harm)


def white(length, seed=1):
    return np.random.default_rng(seed).standard_normal(max(1, int(length * SR)))


def filt(x, lo=None, hi=None):
    """Zero-phase band filter through the FFT: lo = high-pass corner, hi = low-pass corner (Hz)."""
    n = len(x)
    if n < 16:
        return x
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    m = np.ones_like(f)
    if hi:
        m = m / (1 + (f / hi) ** 4)
    if lo:
        m = m / (1 + (lo / np.maximum(f, 1e-3)) ** 4)
    return np.fft.irfft(spec * m, n)


def bell(length, peak=0.5):
    n = max(2, int(length * SR))
    x = np.arange(n) / n
    peak = min(0.98, max(0.02, peak))
    return np.where(x < peak, np.sin(0.5 * np.pi * x / peak) ** 2, np.cos(0.5 * np.pi * (x - peak) / (1 - peak)) ** 2)


def decay_env(length, rate, attack=0.002):
    t = _t(length)
    return np.exp(-rate * t) * np.minimum(1.0, t / attack)


def place(parts):
    end = max(int(at * SR) + len(x) for at, x in parts)
    out = np.zeros(end)
    for at, x in parts:
        i = int(at * SR)
        out[i:i + len(x)] += x
    return out


def mixs(*xs):
    return place([(0, x) for x in xs])


def burst(length, lo, hi, rate, seed=1):
    return unit(filt(white(length, seed), lo, hi)) * decay_env(length, rate, 0.001)


# ---- ui ----------------------------------------------------------------------------------------
@sound("blip")
def _():
    return sine(1320, 0.08, 45)


@sound("beep")
def _():
    return sine(880, 0.2, 3)


@sound("double_beep")
def _():
    b = sine(880, 0.12, 6)
    return place([(0, b), (0.18, b)])


@sound("lock")
def _():
    return place([(0, sine(180, 0.09, 40)), (0.04, sine(1800, 0.04, 110) * 0.6)])


@sound("unlock")
def _():
    return place([(0, sine(1800, 0.04, 110) * 0.6), (0.07, sweep(220, 420, 0.12, 22))])


@sound("toggle")
def _():
    return place([(0, sweep(500, 800, 0.06, 30)), (0.07, sine(1000, 0.05, 80))])


@sound("notify")
def _():
    return place([(0, hits(988, 0.4, 7, ((1, 1), (2, 0.3)))), (0.13, hits(1318, 0.6, 6, ((1, 1), (2, 0.3))))])


@sound("success")
def _():
    return place([(0.08 * i, sine(f, 0.4, 6)) for i, f in enumerate((523, 659, 784, 1046))])


@sound("error")
def _():
    b = hits(140, 0.22, 4, ((1, 1), (2, 0.5), (3, 0.33)))
    return place([(0, b), (0.3, b)])


@sound("swipe")
def _():
    return unit(filt(white(0.2, 2), 800, 3500)) * bell(0.2, 0.4)


@sound("select")
def _():
    return mixs(sine(700, 0.06, 60), sine(1400, 0.05, 80) * 0.5)


@sound("back")
def _():
    return sweep(700, 400, 0.12, 15)


def _key(seed):
    return place([(0, burst(0.03, 1500, 6000, 200, seed) * 0.8), (0, sine(200 + 7 * seed, 0.04, 90) * 0.5)])


@sound("key")
def _():
    return _key(4)


@sound("typing")
def _():
    return place([(o, _key(4 + i)) for i, o in enumerate((0, 0.09, 0.17, 0.3, 0.38, 0.47, 0.6))])


@sound("camera")
def _():
    return place([(0, burst(0.03, 2000, 6500, 150, 5)), (0, sine(140, 0.06, 40) * 0.5),
                  (0.07, burst(0.04, 1500, 5000, 120, 6) * 0.8)])


@sound("scan")
def _():
    n = max(1, int(0.9 * SR))
    f = 300 + 1200 * np.sin(np.pi * np.arange(n) / n)
    return sine(f, 0.9, 0, 0.05) * bell(0.9, 0.5)


def _ping(freq):
    return place([(0, sine(freq, 1.4, 4)), (0.4, sine(freq, 1.0, 5) * 0.35), (0.8, sine(freq, 0.8, 6) * 0.15)])


@sound("ping")
def _():
    return _ping(1200)


@sound("sonar")
def _():
    return _ping(650)


@sound("message")
def _():
    return place([(0, sweep(380, 620, 0.12, 24)), (0.14, hits(1175, 0.6, 6, ((1, 1), (2, 0.25))))])


# ---- transitions -------------------------------------------------------------------------------
@sound("whoosh_fast")
def _():
    return unit(filt(white(0.35, 7), 300, 4500)) * bell(0.35, 0.3)


@sound("whoosh_long")
def _():
    return unit(filt(white(1.3, 74), 150, 3500)) * bell(1.3, 0.45)


@sound("swoosh_up")
def _():
    return place([(0, unit(filt(white(0.5, 8), 400, 5000)) * bell(0.5, 0.7)), (0, sweep(300, 1400, 0.5, 0, 0.05) * 0.25)])


@sound("swoosh_down")
def _():
    return place([(0, unit(filt(white(0.5, 9), 400, 5000)) * bell(0.5, 0.3)), (0, sweep(1400, 300, 0.5, 0, 0.05) * 0.25)])


@sound("impact", 0.5)
def s_impact():
    return place([(0, sweep(130, 38, 0.7, 6, 0.001)), (0, burst(0.5, 60, 900, 16, 9) * 0.7)])


@sound("boom", 0.5)
def _():
    return place([(0, sweep(95, 28, 1.8, 2.2, 0.002)), (0, burst(1.6, 40, 500, 3, 10) * 0.6)])


@sound("sub_drop", 0.45)
def _():
    return sweep(120, 28, 1.5, 1.0, 0.01)


@sound("reverse")
def s_reverse():
    n = max(1, int(1.2 * SR))
    return unit(filt(white(1.2, 11), 500, 6000)) * np.linspace(0, 1, n) ** 2


@sound("stinger", 0.5)
def _():
    return place([(0, hits(110, 1.2, 3, ((1, 1), (1.26, 0.8), (1.5, 0.7)))), (0, burst(0.3, 100, 2500, 12, 12) * 0.8)])


@sound("rise_hit", 0.45)
def _():
    return place([(0, s_reverse()), (1.2, s_impact())])


@sound("transition_hit", 0.45)
def _():
    return place([(0, unit(filt(white(0.6, 75), 300, 5000)) * bell(0.6, 0.9)), (0.58, s_impact())])


@sound("glitch")
def _():
    rng = np.random.default_rng(3)
    parts, at = [], 0.0
    for i in range(9):
        seg = float(rng.uniform(0.015, 0.045))
        f = float(rng.uniform(300, 3200))
        parts.append((at, np.sign(sine(f, seg, 0.0, 0.001)) * 0.35 + unit(white(seg, 20 + i)) * 0.35))
        at += seg + float(rng.uniform(0, 0.03))
    return place(parts)


@sound("static", 0.3)
def _():
    x = unit(filt(white(1.0, 13), 400, 7000))
    return x * (0.75 + 0.25 * np.random.default_rng(14).random(len(x)))


@sound("tv_off")
def _():
    return place([(0, sweep(2800, 60, 0.4, 0, 0.001, True) * decay_env(0.4, 6)), (0, burst(0.12, 800, 6000, 30, 14) * 0.5)])


@sound("power_up")
def _():
    x = sweep(80, 900, 1.0, 0, 0.02, True) + 0.4 * sweep(160, 1800, 1.0, 0, 0.02, True)
    return x * np.linspace(0.2, 1, len(x))


@sound("power_down")
def _():
    return sweep(900, 60, 1.1, 1.5, 0.01, True)


@sound("rewind")
def _():
    return sweep(2200, 500, 0.55, 0, 0.005) * (0.55 + 0.45 * np.sign(np.sin(2 * np.pi * 38 * _t(0.55))))


@sound("fast_forward")
def _():
    return sweep(500, 2200, 0.55, 0, 0.005) * (0.55 + 0.45 * np.sign(np.sin(2 * np.pi * 38 * _t(0.55))))


@sound("teleport")
def _():
    return place([(0, sweep(200, 2400, 0.28, 2, 0.01, True)), (0.3, sweep(2400, 200, 0.28, 2, 0.01, True) * 0.8)])


@sound("record_scratch")
def _():
    return place([(0, sweep(1900, 160, 0.4, 1.5, 0.001) * 0.6),
                  (0, unit(filt(white(0.4, 68), 500, 4000)) * decay_env(0.4, 2.5, 0.001) * 0.5)])


# ---- alert / sci-fi / interface ---------------------------------------------------------------
@sound("alarm", 0.4)
def _():
    seg = 0.25
    return place([(i * seg, hits(620 if i % 2 == 0 else 830, seg * 0.98, 0.5, ((1, 1), (3, 0.35)), 0.005)) for i in range(6)])


@sound("siren", 0.35)
def _():
    n = max(1, int(1.8 * SR))
    f = 750 + 260 * np.sin(2 * np.pi * (np.arange(n) / SR) / 0.9 - np.pi / 2)
    return sine(f, 1.8, 0, 0.05)


@sound("warning")
def _():
    b = hits(440, 0.14, 6, ((1, 1), (2, 0.4)))
    return place([(i * 0.24, b) for i in range(3)])


@sound("hum", 0.2)
def _():
    x = hits(60, 2.5, 0, ((1, 1), (2, 0.6), (3, 0.4), (5, 0.15)), 0.4)
    return x * (0.85 + 0.15 * np.sin(2 * np.pi * 3 * _t(2.5))) * bell(2.5, 0.5) ** 0.5


@sound("drone", 0.2)
def _():
    return mixs(*[sine(f, 3.2, 0, 0.6) for f in (55, 55.6, 82.4, 110.3)]) * bell(3.2, 0.5) ** 0.5


@sound("laser")
def _():
    return sweep(2600, 320, 0.3, 9, 0.001, True)


@sound("laser_charge")
def _():
    return sweep(200, 2600, 1.0, 0, 0.02, True) * (0.75 + 0.25 * np.sin(2 * np.pi * 22 * _t(1.0)))


@sound("zap")
def _():
    return place([(0, burst(0.14, 1200, 6500, 28, 15)), (0, sweep(3200, 700, 0.14, 18, 0.001) * 0.6)])


@sound("beam")
def _():
    return sweep(330, 640, 1.1, 0, 0.05) * (0.7 + 0.3 * np.sin(2 * np.pi * 28 * _t(1.1))) * bell(1.1, 0.5) ** 0.5


@sound("engine", 0.28)
def _():
    rumble = unit(filt(white(2.2, 16), 30, 170)) * (1 + 0.35 * np.sin(2 * np.pi * 13 * _t(2.2)))
    return mixs(rumble, 0.5 * hits(52, 2.2, 0, ((1, 1), (2, 0.4)), 0.3)) * bell(2.2, 0.4) ** 0.5


@sound("hyperspace", 0.3)
def _():
    n = max(1, int(1.7 * SR))
    return place([(0, sweep(60, 1800, 1.7, 0, 0.05, True) * np.linspace(0.1, 1, n)),
                  (0, unit(filt(white(1.7, 17), 300, 6000)) * np.linspace(0, 0.7, n) ** 2)])


@sound("launch", 0.4)
def _():
    n = max(1, int(3.2 * SR))
    return place([(0, unit(filt(white(3.2, 77), 40, 700)) * bell(3.2, 0.35) ** 0.5),
                  (0, hits(48, 3.2, 0.2, ((1, 1), (2, 0.5)), 0.2) * 0.6),
                  (0, unit(filt(white(3.2, 78), 800, 5000)) * np.linspace(0, 0.5, n) ** 2 * 0.5)])


@sound("hud_on")
def _():
    return place([(0.07 * i, sine(f, 0.09, 35)) for i, f in enumerate((800, 1000, 1300, 1700))])


@sound("data")
def _():
    rng = np.random.default_rng(18)
    return place([(i * 0.055, sweep(float(rng.uniform(600, 2400)), float(rng.uniform(600, 2400)), 0.045, 10, 0.002))
                  for i in range(12)])


@sound("countdown")
def _():
    b = sine(880, 0.14, 10)
    return place([(0, b), (1, b), (2, b), (3, hits(1320, 0.7, 3, ((1, 1), (2, 0.3))))])


@sound("flatline", 0.22)
def _():
    return sine(1000, 2.0, 0, 0.01)


@sound("heartbeat")
def _():
    return place([(0, sine(62, 0.2, 22)), (0.04, burst(0.1, 40, 200, 30, 21) * 0.4), (0.24, sine(52, 0.2, 24) * 0.75)])


@sound("boing")
def _():
    t = _t(0.8)
    return sine(300 + 260 * np.exp(-6 * t) * np.sin(2 * np.pi * 13 * t), 0.8, 3.5, 0.002)


@sound("magic")
def _():
    rng = np.random.default_rng(90)
    sparks = [(float(rng.uniform(0, 0.8)), sine(float(rng.uniform(2200, 5200)), 0.14, 24) * 0.35) for _ in range(10)]
    return place([(0, sweep(500, 3200, 0.9, 0, 0.02, True) * bell(0.9, 0.7) * 0.5)] + sparks)


@sound("fill", 0.3)
def _():
    return sweep(300, 1300, 1.0, 0, 0.02)


@sound("counter")
def _():
    return place([(1.0 * (1 - (1 - i / 14) ** 1.8), sine(1000, 0.025, 140) * 0.7) for i in range(14)])


# ---- nature ------------------------------------------------------------------------------------
@sound("wind", 0.2)
def _():
    am = 0.55 + 0.45 * np.sin(2 * np.pi * 0.45 * _t(3.2) + 1) ** 2
    return unit(filt(white(3.2, 22), 120, 900)) * am * bell(3.2, 0.5) ** 0.5


@sound("rain", 0.2)
def _():
    x = unit(filt(white(3.0, 23), 1800, 7000))
    return x * (0.75 + 0.25 * np.random.default_rng(24).random(len(x))) * bell(3.0, 0.5) ** 0.25


@sound("thunder", 0.5)
def _():
    rumble = unit(filt(white(3.0, 26), 30, 260)) * decay_env(3.0, 1.1, 0.05) * (0.7 + 0.3 * np.sin(2 * np.pi * 6 * _t(3.0)))
    return place([(0, burst(0.15, 800, 5000, 25, 25) * 0.6), (0.05, rumble)])


@sound("waves", 0.22)
def _():
    return place([(0, unit(filt(white(2.2, 27), 90, 1800)) * bell(2.2, 0.5)),
                  (1.6, unit(filt(white(2.4, 28), 90, 1800)) * bell(2.4, 0.5))])


@sound("crackle", 0.25)
def _():
    rng = np.random.default_rng(29)
    pops = [(float(rng.uniform(0, 2.9)), burst(0.012, 1200, 7000, 300, 30 + i) * float(rng.uniform(0.2, 1))) for i in range(40)]
    return place([(0, unit(filt(white(3.0, 29), 60, 320)) * 0.15)] + pops)


@sound("drip")
def _():
    return place([(0, sweep(1900, 950, 0.07, 45, 0.001)), (0.12, sweep(1900, 950, 0.07, 45, 0.001) * 0.3)])


@sound("splash")
def _():
    return place([(0, burst(0.6, 500, 6000, 9, 31)), (0.05, sweep(300, 900, 0.12, 25) * 0.4), (0.12, sweep(400, 1100, 0.1, 25) * 0.3)])


@sound("bubbles")
def _():
    rng = np.random.default_rng(32)
    parts = []
    for _ in range(6):
        f = float(rng.uniform(250, 700))
        parts.append((float(rng.uniform(0, 0.8)), sweep(f, f * 2.2, 0.1, 24)))
    return place(parts)


@sound("bubble")
def _():
    return sweep(300, 900, 0.12, 25)


# ---- objects, people, places ------------------------------------------------------------------
@sound("knock")
def _():
    one = place([(0, sine(190, 0.09, 42)), (0, burst(0.05, 200, 1500, 70, 40) * 0.5)])
    return place([(0, one), (0.2, one), (0.4, one)])


@sound("door_close", 0.45)
def _():
    return place([(0, sine(85, 0.5, 9)), (0, burst(0.35, 100, 900, 18, 41) * 0.7)])


def _step(seed):
    return place([(0, burst(0.14, 80, 700, 38, seed)), (0, sine(110, 0.14, 30) * 0.6)])


@sound("footstep")
def _():
    return _step(42)


@sound("footsteps")
def _():
    return place([(0.5 * i, _step(42 + i) * (0.9 if i % 2 else 1.0)) for i in range(4)])


@sound("stomp", 0.45)
def _():
    return place([(0, sine(65, 0.35, 10)), (0, burst(0.2, 60, 800, 20, 43) * 0.8)])


@sound("thud")
def _():
    return place([(0, sine(100, 0.22, 26)), (0, burst(0.1, 60, 600, 40, 82) * 0.5)])


@sound("clap")
def _():
    return place([(0.012 * i, burst(0.06, 700, 4500, 55, 44 + i)) for i in range(3)] + [(0.03, burst(0.25, 600, 3500, 16, 50) * 0.5)])


@sound("snap")
def _():
    return place([(0, burst(0.05, 1500, 6500, 200, 51)), (0, sine(2200, 0.03, 120) * 0.3)])


@sound("ticktock")
def _():
    return place([(0, sine(1800, 0.03, 140)), (0.5, sine(1350, 0.03, 140) * 0.9)])


@sound("bell")
def _():
    return hits(880, 2.2, 2.4, ((1, 1), (2.76, 0.45), (5.4, 0.2)), 0.002)


@sound("gong", 0.45)
def _():
    return hits(110, 3.2, 1.3, ((1, 1), (1.47, 0.7), (2.09, 0.6), (2.56, 0.45), (3.2, 0.3)), 0.015)


@sound("coin")
def _():
    return place([(0, sine(988, 0.09, 28)), (0.07, hits(1319, 0.5, 6, ((1, 1), (2, 0.25))))])


@sound("cash")
def _():
    return place([(0, burst(0.05, 1500, 6000, 120, 52)), (0.05, burst(0.05, 2000, 7000, 120, 53) * 0.7),
                  (0.12, hits(2093, 0.7, 5, ((1, 1), (1.5, 0.3))) * 0.8)])


@sound("sparkle")
def _():
    rng = np.random.default_rng(54)
    return place([(float(rng.uniform(0, 0.5)), sine(float(rng.uniform(2000, 5200)), 0.15, 22) * float(rng.uniform(0.4, 1)))
                  for _ in range(10)])


@sound("chime")
def _():
    return place([(0.11 * i, hits(f, 1.4, 3.2, ((1, 1), (3, 0.1)))) for i, f in enumerate((1568, 1319, 1760, 2093))])


@sound("harp")
def _():
    return place([(0.07 * i, hits(f, 0.9, 5, ((1, 1), (2, 0.3)))) for i, f in enumerate((262, 330, 392, 523, 659, 784, 1047, 1319))])


@sound("pluck")
def _():
    return hits(330, 0.9, 5, ((1, 1), (2, 0.6), (3, 0.4), (4, 0.2)))


@sound("page")
def _():
    return place([(0, unit(filt(white(0.28, 69), 900, 5500)) * bell(0.28, 0.3)),
                  (0.2, unit(filt(white(0.12, 70), 1500, 6000)) * bell(0.12, 0.4) * 0.5)])


@sound("write")
def _():
    return place([(i * 0.05, unit(filt(white(0.04, 71 + i), 2500, 7000)) * bell(0.04, 0.5)) for i in range(9)])


@sound("stamp")
def _():
    return place([(0, sine(95, 0.3, 16)), (0, burst(0.15, 200, 3000, 35, 72) * 0.8)])


@sound("crumple")
def _():
    rng = np.random.default_rng(73)
    return place([(float(rng.uniform(0, 0.6)), burst(0.02, 1200, 6500, 160, 80 + i) * float(rng.uniform(0.3, 1))) for i in range(25)])


@sound("glass")
def _():
    rng = np.random.default_rng(91)
    parts = [(0, burst(0.3, 2500, 7000, 18, 81))]
    parts += [(float(rng.uniform(0, 0.35)), hits(float(rng.uniform(2500, 6500)), 0.25, 18) * float(rng.uniform(0.3, 0.8)))
              for _ in range(12)]
    return place(parts)


@sound("explosion", 0.5)
def _():
    return place([(0, burst(1.6, 40, 3000, 3.0, 79)), (0, sweep(110, 30, 1.4, 2.2, 0.002) * 0.9)])


# ---- music, sport, game ------------------------------------------------------------------------
@sound("drumroll")
def _():
    x = unit(filt(white(1.3, 60), 900, 6000))
    return x * (0.45 + 0.55 * (np.sin(2 * np.pi * 26 * _t(1.3)) > 0)) * np.linspace(0.25, 1, len(x))


@sound("crash", 0.4)
def _():
    return unit(filt(white(2.2, 61), 2500, 7000)) * decay_env(2.2, 2.2, 0.002)


@sound("kick", 0.45)
def _():
    return sweep(160, 48, 0.35, 9, 0.001)


@sound("snare")
def _():
    return place([(0, burst(0.25, 1500, 7500, 20, 62)), (0, sine(195, 0.15, 30) * 0.6)])


@sound("hat")
def _():
    return burst(0.08, 4500, 7500, 80, 63)


@sound("tom", 0.45)
def _():
    return sweep(190, 85, 0.4, 8, 0.001)


@sound("applause", 0.3)
def _():
    n = max(1, int(3.2 * SR))
    r = np.random.default_rng(64).random(int(3.2 * 24) + 2)
    am = 0.5 + 0.5 * np.interp(np.linspace(0, len(r) - 1, n), np.arange(len(r)), r)
    return unit(filt(white(3.2, 64), 900, 6500)) * am * bell(3.2, 0.3) ** 0.5


@sound("cheer", 0.3)
def _():
    return unit(filt(white(2.6, 65), 250, 3200)) * (0.75 + 0.25 * np.sin(2 * np.pi * 5 * _t(2.6))) * bell(2.6, 0.25)


@sound("air_horn", 0.42)
def _():
    return mixs(*[hits(f, 1.0, 0.7, ((1, 1), (2, 0.5), (3, 0.3)), 0.03) for f in (415, 523, 622)])


@sound("buzzer", 0.4)
def _():
    return hits(120, 1.0, 0.3, tuple((k, 1 / k) for k in (1, 3, 5, 7, 9, 11)), 0.005)


@sound("whistle")
def _():
    f = 2900 + 140 * np.sin(2 * np.pi * 40 * _t(0.7))
    return sine(f, 0.7, 0, 0.02) + 0.15 * unit(filt(white(0.7, 66), 2500, 6000))


@sound("ball_bounce")
def _():
    return place([(o, sweep(210, 120, 0.12, 28, 0.001) * a) for o, a in ((0, 1), (0.42, 0.8), (0.76, 0.6), (1.02, 0.45), (1.22, 0.3), (1.36, 0.2))])


@sound("net")
def _():
    return unit(filt(white(0.4, 67), 1800, 7000)) * bell(0.4, 0.35)


@sound("levelup")
def _():
    return place([(0.07 * i, hits(f, 0.5, 7, ((1, 1), (2, 0.25)))) for i, f in enumerate((523, 659, 784, 1046, 1318))])


@sound("fail")
def _():
    return place([(0.24 * i, hits(f, 0.3, 5, ((1, 1), (2, 0.5), (3, 0.3)))) for i, f in enumerate((311, 293, 277, 246))])


@sound("tada")
def _():
    note = hits(392, 0.14, 10, ((1, 1), (2, 0.3)))
    chord = mixs(sine(523, 1, 3), sine(659, 1, 3), sine(784, 1, 3), sine(1046, 1, 3.5) * 0.6)
    return place([(0, note), (0.16, note), (0.32, chord)])


@sound("ding_dong")
def _():
    return place([(0, hits(659, 1.2, 3.5, ((1, 1), (2, 0.3)))), (0.5, hits(523, 1.5, 3, ((1, 1), (2, 0.3))))])


@sound("swell", 0.25)
def _():
    return mixs(*[sine(f, 2.2, 0, 0.9) for f in (220, 277, 330)]) * bell(2.2, 0.75)


@sound("pad", 0.2)
def _():
    return mixs(*[sine(f, 3.0, 0, 0.6) for f in (261.6, 329.6, 392, 523)]) * bell(3.0, 0.5) ** 0.7


@sound("tension", 0.22)
def _():
    return mixs(sine(110, 3, 0, 0.5), sine(116.5, 3, 0, 0.5), sine(233, 3, 0, 0.8) * 0.4) * bell(3.0, 0.5) ** 0.7


@sound("riser_long", 0.3)
def _():
    n = max(1, int(3.0 * SR))
    return place([(0, sweep(120, 1600, 3.0, 0, 0.1, True) * np.linspace(0.05, 1, n) ** 1.5),
                  (0, unit(filt(white(3.0, 76), 400, 6000)) * np.linspace(0, 0.8, n) ** 2)])


# ---- public API --------------------------------------------------------------------------------
def _finish(x, peak):
    x = np.nan_to_num(np.asarray(x, dtype=float)).copy()
    n = len(x)
    a, r = min(int(0.002 * SR), n // 4), min(int(0.04 * SR), n // 3)
    if a > 1:
        x[:a] *= np.linspace(0, 1, a)
    if r > 1:
        x[-r:] *= np.linspace(1, 0, r)
    m = float(np.max(np.abs(x))) if n else 0.0
    return x * (peak / m) if m > 1e-9 else x


def make(name):
    """Return the samples (mono, 44100 Hz, float) for an extra sound, or None if the name is unknown."""
    item = B.get(name)
    if item is None:
        return None
    fn, peak = item
    return _finish(fn(), peak)


NAMES = sorted(B)
