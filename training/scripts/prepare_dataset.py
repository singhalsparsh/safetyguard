"""
prepare_dataset.py - Convert raw frames / Roboflow export to SafeSight YOLO format.
Creates train/val layout with verified labels.
"""
import os
import shutil
import argparse
import random
from pathlib import Path

def prepare_dataset(src: str, dst: str, val_split: float = 0.2):
    src_path = Path(src)
    dst_path = Path(dst)

    if not src_path.exists():
        raise FileNotFoundError(f"Source directory does not exist: {src}")

    for split in ["train", "val"]:
        (dst_path / "images" / split).mkdir(parents=True, exist_ok=True)
        (dst_path / "labels" / split).mkdir(parents=True, exist_ok=True)

    # Collect images
    image_exts = {".jpg", ".jpeg", ".png", ".bmp"}
    images = [f for f in src_path.rglob("*") if f.suffix.lower() in image_exts]
    print(f"[PREPARE] Found {len(images)} images in {src}")

    random.seed(42)
    random.shuffle(images)

    val_count = int(len(images) * val_split)
    val_set = set(images[:val_count])

    copied_images = 0
    copied_labels = 0

    for img_file in images:
        split = "val" if img_file in val_set else "train"
        label_file = img_file.with_suffix(".txt")

        # Copy image
        target_img = dst_path / "images" / split / img_file.name
        shutil.copy2(img_file, target_img)
        copied_images += 1

        # Copy corresponding label if exists
        if label_file.exists():
            target_lbl = dst_path / "labels" / split / label_file.name
            shutil.copy2(label_file, target_lbl)
            copied_labels += 1
        else:
            # Create empty label file for negative samples
            target_lbl = dst_path / "labels" / split / (img_file.stem + ".txt")
            target_lbl.touch()

    print(f"[PREPARE] Successfully prepared {copied_images} images and {copied_labels} labels into {dst}")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Prepare dataset into standard YOLO format")
    parser.add_argument("--src", type=str, required=True, help="Source directory containing images and txt labels")
    parser.add_argument("--dst", type=str, required=True, help="Destination directory for YOLO dataset")
    parser.add_argument("--val-split", type=float, default=0.2, help="Validation fraction (default: 0.2)")
    args = parser.parse_args()

    prepare_dataset(args.src, args.dst, args.val_split)

