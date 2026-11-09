"""
generate_demo_videos.py - Generates realistic 1280x720 MP4 demo clips for SafeSight v2.
Produces:
1. ppe_violation_demo.mp4 (Worker with orange vest but NO helmet)
2. fire_smoke_demo.mp4 (Industrial fire and smoke hazard)
3. low_light_demo.mp4 (Dimly-lit night shift foundry feed)
"""
import os
import cv2
import numpy as np
import math

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "samples")
os.makedirs(OUT_DIR, exist_ok=True)

WIDTH, HEIGHT = 1280, 720
FPS = 24
DURATION_SEC = 10
TOTAL_FRAMES = FPS * DURATION_SEC

# Try mp4v or avc1 fourcc
FOURCC = cv2.VideoWriter_fourcc(*"mp4v")

def draw_industrial_background(frame, brightness=1.0):
    # Industrial floor gradient
    for y in range(HEIGHT):
        ratio = y / HEIGHT
        if ratio < 0.4:
            # Plant upper walls / steel trusses
            col = int((30 + 15 * ratio) * brightness)
            frame[y, :] = (col + 5, col, col - 5)
        else:
            # Concrete industrial floor
            floor_ratio = (ratio - 0.4) / 0.6
            col = int((50 + 40 * floor_ratio) * brightness)
            frame[y, :] = (col - 5, col, col - 10)

    # Perspective floor safety grid lines
    line_col = (int(30 * brightness), int(140 * brightness), int(160 * brightness)) # yellow safety line
    cv2.line(frame, (100, HEIGHT), (450, int(HEIGHT * 0.4)), line_col, 3)
    cv2.line(frame, (WIDTH - 100, HEIGHT), (WIDTH - 450, int(HEIGHT * 0.4)), line_col, 3)

    # Heavy industrial pillars / furnace machinery
    pillar_col = (int(45 * brightness), int(45 * brightness), int(55 * brightness))
    cv2.rectangle(frame, (80, int(HEIGHT * 0.15)), (180, HEIGHT), pillar_col, -1)
    cv2.rectangle(frame, (WIDTH - 220, int(HEIGHT * 0.1)), (WIDTH - 100, HEIGHT), pillar_col, -1)

    # Steel beam girder across ceiling
    cv2.rectangle(frame, (0, 0), (WIDTH, int(HEIGHT * 0.12)), (int(40 * brightness), int(40 * brightness), int(45 * brightness)), -1)
    for x in range(50, WIDTH, 120):
        cv2.line(frame, (x, 0), (x + 60, int(HEIGHT * 0.12)), (int(25 * brightness), int(25 * brightness), int(30 * brightness)), 2)

    # Machine control panels with small LEDs
    cv2.rectangle(frame, (900, 320), (1050, 520), (int(35 * brightness), int(40 * brightness), int(42 * brightness)), -1)
    led_green = (0, int(220 * brightness), int(50 * brightness))
    led_amber = (0, int(180 * brightness), int(220 * brightness))
    cv2.circle(frame, (930, 350), 6, led_green, -1)
    cv2.circle(frame, (960, 350), 6, led_amber, -1)
    cv2.circle(frame, (990, 350), 6, led_green, -1)

def generate_ppe_video():
    path = os.path.join(OUT_DIR, "ppe_violation_demo.mp4")
    out = cv2.VideoWriter(path, FOURCC, FPS, (WIDTH, HEIGHT))
    print(f"[VIDEO] Generating {path} ({TOTAL_FRAMES} frames)...")

    for i in range(TOTAL_FRAMES):
        frame = np.zeros((HEIGHT, WIDTH, 3), dtype=np.uint8)
        draw_industrial_background(frame, brightness=1.0)

        # Worker walking smoothly across the plant floor
        t = (i / TOTAL_FRAMES) * 2 * math.pi
        walk_offset_x = int(math.sin(t) * 160)
        bobbing_y = int(math.sin(i * 0.6) * 4)

        base_x = 580 + walk_offset_x
        base_y = 440 + bobbing_y

        worker_scale = 1.05

        # Legs (dark navy industrial pants)
        leg_col = (70, 45, 30)
        # Left leg & right leg with walking stride
        leg_stride = int(math.sin(i * 0.6) * 18)
        cv2.rectangle(frame, (base_x - 22, base_y), (base_x - 6, base_y + 160 + leg_stride), leg_col, -1)
        cv2.rectangle(frame, (base_x + 6, base_y), (base_x + 22, base_y + 160 - leg_stride), leg_col, -1)

        # Steel toe boots (black)
        cv2.rectangle(frame, (base_x - 26, base_y + 155 + leg_stride), (base_x - 4, base_y + 175 + leg_stride), (20, 20, 25), -1)
        cv2.rectangle(frame, (base_x + 4, base_y + 155 - leg_stride), (base_x + 26, base_y + 175 - leg_stride), (20, 20, 25), -1)

        # Torso: High-Visibility Orange Safety Vest
        vest_col = (25, 120, 240) # BGR for vibrant safety orange
        cv2.rectangle(frame, (base_x - 45, base_y - 140), (base_x + 45, base_y), vest_col, -1)

        # Reflective silver stripes on vest (horizontal + vertical)
        silver = (210, 220, 225)
        cv2.rectangle(frame, (base_x - 45, base_y - 45), (base_x + 45, base_y - 32), silver, -1)
        cv2.rectangle(frame, (base_x - 30, base_y - 140), (base_x - 18, base_y), silver, -1)
        cv2.rectangle(frame, (base_x + 18, base_y - 140), (base_x + 30, base_y), silver, -1)

        # Arms
        cv2.rectangle(frame, (base_x - 62, base_y - 130), (base_x - 45, base_y - 30), (35, 110, 220), -1)
        cv2.rectangle(frame, (base_x + 45, base_y - 130), (base_x + 62, base_y - 30), (35, 110, 220), -1)

        # Neck & Head
        skin_tone = (140, 175, 215)
        cv2.rectangle(frame, (base_x - 12, base_y - 165), (base_x + 12, base_y - 140), skin_tone, -1)
        cv2.ellipse(frame, (base_x, base_y - 185), (28, 35), 0, 0, 360, skin_tone, -1)

        # Hair (NO HELMET! Missing PPE clearly visible)
        hair_col = (25, 30, 40)
        cv2.ellipse(frame, (base_x, base_y - 198), (28, 20), 0, 180, 360, hair_col, -1)
        cv2.circle(frame, (base_x - 18, base_y - 192), 10, hair_col, -1)
        cv2.circle(frame, (base_x + 18, base_y - 192), 10, hair_col, -1)

        # Timestamp CCTV overlay in corner
        time_str = f"CAM-01 [FOUNDRY BAY] 2026-11-01 12:44:{i%60:02d}.{int((i%FPS)*41):03d}"
        cv2.putText(frame, time_str, (30, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (200, 210, 220), 2, cv2.LINE_AA)

        out.write(frame)

    out.release()
    print(f"[VIDEO] Successfully generated {path}")

def generate_fire_video():
    path = os.path.join(OUT_DIR, "fire_smoke_demo.mp4")
    out = cv2.VideoWriter(path, FOURCC, FPS, (WIDTH, HEIGHT))
    print(f"[VIDEO] Generating {path} ({TOTAL_FRAMES} frames)...")

    np.random.seed(42)

    for i in range(TOTAL_FRAMES):
        frame = np.zeros((HEIGHT, WIDTH, 3), dtype=np.uint8)
        draw_industrial_background(frame, brightness=0.85)

        # Furnace bay structure at center-right
        furnace_x, furnace_y = 750, 420
        cv2.rectangle(frame, (furnace_x - 120, furnace_y - 100), (furnace_x + 120, furnace_y + 180), (35, 40, 45), -1)
        cv2.rectangle(frame, (furnace_x - 90, furnace_y - 60), (furnace_x + 90, furnace_y + 120), (15, 18, 22), -1)

        # Rising Smoke Plumes (Alpha Blending)
        smoke_overlay = frame.copy()
        for s in range(12):
            smoke_age = (i * 2 + s * 25) % 200
            smoke_y = furnace_y - 60 - int(smoke_age * 1.8)
            drift_x = furnace_x + int(math.sin(smoke_y * 0.02 + s) * 35) + int(smoke_age * 0.25)
            smoke_radius = int(25 + smoke_age * 0.45)
            smoke_col = int(80 + s * 8)
            cv2.circle(smoke_overlay, (drift_x, smoke_y), smoke_radius, (smoke_col, smoke_col, smoke_col), -1)

        cv2.addWeighted(smoke_overlay, 0.4, frame, 0.6, 0, frame)

        # Roaring Fire & Flames
        flame_overlay = frame.copy()
        num_flames = 16
        for f in range(num_flames):
            f_height = int(90 + np.random.randint(-15, 35) + math.sin(i * 0.8 + f) * 20)
            f_x = furnace_x - 65 + f * 9
            f_y_base = furnace_y + 100

            # Yellow/Orange/Red flame gradient
            pts = np.array([
                [f_x - 12, f_y_base],
                [f_x + 12, f_y_base],
                [f_x + np.random.randint(-6, 6), f_y_base - f_height]
            ], np.int32)

            col = (
                np.random.randint(0, 30),     # B
                np.random.randint(120, 220),  # G (high = yellow/orange)
                np.random.randint(220, 255)   # R
            )
            cv2.fillPoly(flame_overlay, [pts], col)

        cv2.addWeighted(flame_overlay, 0.85, frame, 0.15, 0, frame)

        # Pulsing orange furnace glow on floor
        glow_alpha = 0.25 + 0.1 * math.sin(i * 0.5)
        glow_overlay = frame.copy()
        cv2.ellipse(glow_overlay, (furnace_x, furnace_y + 130), (220, 80), 0, 0, 360, (20, 100, 240), -1)
        cv2.addWeighted(glow_overlay, glow_alpha, frame, 1 - glow_alpha, 0, frame)

        # Danger HUD stamp
        time_str = f"CAM-01 [FOUNDRY BAY] 2026-11-01 12:44:{i%60:02d}.{int((i%FPS)*41):03d} HAZARD DETECTED"
        cv2.putText(frame, time_str, (30, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (80, 80, 240), 2, cv2.LINE_AA)

        out.write(frame)

    out.release()
    print(f"[VIDEO] Successfully generated {path}")

def generate_low_light_video():
    path = os.path.join(OUT_DIR, "low_light_demo.mp4")
    out = cv2.VideoWriter(path, FOURCC, FPS, (WIDTH, HEIGHT))
    print(f"[VIDEO] Generating {path} ({TOTAL_FRAMES} frames)...")

    for i in range(TOTAL_FRAMES):
        frame = np.zeros((HEIGHT, WIDTH, 3), dtype=np.uint8)
        # Dim ambient brightness (Y ~ 35-45)
        draw_industrial_background(frame, brightness=0.25)

        t = (i / TOTAL_FRAMES) * 2 * math.pi
        base_x = 580 + int(math.sin(t) * 140)
        base_y = 440

        # Faint worker in shadows
        cv2.rectangle(frame, (base_x - 18, base_y), (base_x + 18, base_y + 160), (30, 20, 15), -1)
        # Dim orange vest in the dark
        cv2.rectangle(frame, (base_x - 45, base_y - 140), (base_x + 45, base_y), (10, 50, 100), -1)
        # Reflective stripe glows slightly
        cv2.rectangle(frame, (base_x - 45, base_y - 45), (base_x + 45, base_y - 32), (100, 110, 120), -1)
        # Faint face
        cv2.ellipse(frame, (base_x, base_y - 185), (28, 35), 0, 0, 360, (50, 65, 80), -1)

        # Sensor noise
        noise = np.random.normal(0, 12, (HEIGHT, WIDTH, 3)).astype(np.int16)
        noisy = np.clip(frame.astype(np.int16) + noise, 0, 255).astype(np.uint8)

        time_str = f"CAM-01 [NIGHT SHIFT 03:14 AM] 2026-11-01 03:14:{i%60:02d} Y=38 LOW-LIGHT"
        cv2.putText(noisy, time_str, (30, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (120, 120, 130), 2, cv2.LINE_AA)

        out.write(noisy)

    out.release()
    print(f"[VIDEO] Successfully generated {path}")

if __name__ == "__main__":
    generate_ppe_video()
    generate_fire_video()
    generate_low_light_video()
    print("\n✅ All 3 demo video clips generated successfully in data/samples/!")

