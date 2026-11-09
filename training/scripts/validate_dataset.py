"""
validate_dataset.py - Checks image/label pairing, class balance, and bbox sanity for YOLO dataset.
"""
import os
import sys
import yaml
import argparse
from pathlib import Path
from collections import Counter

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

def validate_dataset(yaml_path: str):
    yaml_file = Path(yaml_path)
    if not yaml_file.exists():
        raise FileNotFoundError(f"YAML config not found: {yaml_path}")

    with open(yaml_file, "r") as f:
        cfg = yaml.safe_load(f)

    required_keys = ["path", "train", "val", "nc", "names"]
    for k in required_keys:
        if k not in cfg:
            raise ValueError(f"Missing required key '{k}' in {yaml_path}")

    base_path = Path(cfg["path"])
    if not base_path.is_absolute() and not base_path.exists():
        base_path = yaml_file.parent / cfg["path"]
    if not base_path.exists():
        base_path = Path.cwd() / cfg["path"]
    nc = cfg["nc"]
    names = cfg["names"]

    print(f"\n[VALIDATE] Validating dataset from {yaml_path}")
    print(f"[VALIDATE] Classes ({nc}): {names}")

    overall_errors = 0
    class_counts = Counter()

    for split in ["train", "val"]:
        split_rel = cfg[split]
        img_dir = (base_path / split_rel).resolve()
        # Label dir is typically ../labels/<split> or replacing /images/ with /labels/
        lbl_dir = Path(str(img_dir).replace("images", "labels"))

        if not img_dir.exists():
            print(f"[ERROR] Image directory does not exist: {img_dir}")
            overall_errors += 1
            continue

        images = list(img_dir.glob("*.jpg")) + list(img_dir.glob("*.png")) + list(img_dir.glob("*.jpeg"))
        print(f"[VALIDATE] {split.upper()} set: found {len(images)} images in {img_dir}")

        if len(images) == 0:
            print(f"[ERROR] {split.upper()} set has 0 images!")
            overall_errors += 1

        for img in images:
            lbl_file = lbl_dir / (img.stem + ".txt")
            if not lbl_file.exists():
                print(f"[WARN] Missing label file for image: {img.name}")
                continue

            with open(lbl_file, "r") as lf:
                lines = lf.readlines()
                for line_idx, line in enumerate(lines):
                    parts = line.strip().split()
                    if not parts:
                        continue
                    if len(parts) != 5:
                        print(f"[ERROR] Invalid format in {lbl_file.name}:{line_idx}: {line.strip()}")
                        overall_errors += 1
                        continue

                    cls_id = int(parts[0])
                    x, y, w, h = map(float, parts[1:])

                    if cls_id < 0 or cls_id >= nc:
                        print(f"[ERROR] Class ID {cls_id} out of range [0, {nc-1}] in {lbl_file.name}")
                        overall_errors += 1

                    if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and 0.0 <= w <= 1.0 and 0.0 <= h <= 1.0):
                        print(f"[ERROR] Bounding box values out of [0, 1] in {lbl_file.name}: {x}, {y}, {w}, {h}")
                        overall_errors += 1

                    class_counts[cls_id] += 1

    print("\n[VALIDATE] Class distribution:")
    for cid in range(nc):
        cname = names[cid] if isinstance(names, list) else names.get(cid, str(cid))
        print(f"  Class {cid} ({cname}): {class_counts[cid]} annotations")

    if overall_errors > 0:
        raise RuntimeError(f"Dataset validation failed with {overall_errors} errors!")

    print("[VALIDATE] ✅ Dataset passed all validation checks cleanly.\n")
    return True

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate YOLO dataset layout and bounding boxes")
    parser.add_argument("--data", type=str, required=True, help="Path to dataset YAML file")
    args = parser.parse_args()

    try:
        validate_dataset(args.data)
    except Exception as e:
        print(f"[FATAL] {e}", file=sys.stderr)
        sys.exit(1)
