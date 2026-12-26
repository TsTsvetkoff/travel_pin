"""Make light previews of new certificates in static/diplomas. Needs: pip install pillow"""
from pathlib import Path
from PIL import Image

FOLDER = Path(__file__).resolve().parents[1] / 'static/diplomas'
(FOLDER / 'previews').mkdir(exist_ok=True)
for path in sorted(p for p in FOLDER.iterdir() if p.suffix.lower() in {'.png', '.jpg', '.jpeg', '.gif'}):
    image = Image.open(path).convert('RGB')
    image.thumbnail((1100, 1000))
    image.save(FOLDER / 'previews' / f'{path.stem}.webp', quality=80, method=6)
    print(path.name, '->', f'previews/{path.stem}.webp')
