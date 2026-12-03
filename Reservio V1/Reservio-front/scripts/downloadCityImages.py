"""Download the selected Commons photos and keep their attribution metadata."""
import html
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
PHOTOS = [
    ('paris', 'Paris', 'Eiffel tower from trocadero.jpg'),
    ('lyon', 'Lyon', 'Lyon , Sa\u00f4ne, Palais de justice et Fourvi\u00e8res.jpg'),
    ('marseille', 'Marseille', 'Vieux-Port de Marseille, France.jpg'),
    ('bordeaux', 'Bordeaux', 'Bordeaux - Place de la Bourse 10.jpg'),
    ('nice', 'Nice', 'Promenade des Anglais (Nice), France.jpg'),
    ('toulouse', 'Toulouse', 'Toulouse Capitole Ext\u00e9rieure Facade 3.jpg'),
]

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'ReservioProject/1.0 (educational catalogue)'}), timeout=45)

photos = []
directory = ROOT / 'public/images/cities'
directory.mkdir(parents=True, exist_ok=True)
for key, city, filename in PHOTOS:
    params = {'action': 'query', 'titles': 'File:' + filename, 'prop': 'imageinfo', 'iiprop': 'url|extmetadata', 'iiurlwidth': 960, 'format': 'json'}
    info = next(iter(json.load(get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(params)))['query']['pages'].values()))['imageinfo'][0]
    meta = info['extmetadata']
    license_name = meta['LicenseShortName']['value']
    if license_name not in ['CC BY 4.0', 'CC BY-SA 4.0', 'CC BY-SA 3.0']:
        raise ValueError('Review license: ' + license_name)
    with get(info['thumburl']) as response:
        data = response.read()
        if not data.startswith(b'\xff\xd8'):
            raise ValueError('Expected JPEG')
    (directory / (key + '.jpg')).write_bytes(data)
    photos.append({'id': key, 'city': city, 'src': '/images/cities/' + key + '.jpg',
        'author': html.unescape(re.sub('<[^>]+>', '', meta['Artist']['value'])).strip(),
        'license': license_name, 'licenseUrl': meta['LicenseUrl']['value'], 'source': info['descriptionurl']})
    print(key, len(data), 'bytes')
(ROOT / 'src/Modules/Catalogue/cityImages.js').write_text('export const cityImages = ' + json.dumps(photos, ensure_ascii=False, indent=2) + ';\nexport const cityImage = id => cityImages.find(image => image.id === id);\n', encoding='utf-8')
(directory / 'credits.json').write_text(json.dumps({'modifications': 'Wikimedia thumbnails, displayed with CSS object-fit cropping. Photos retain their respective licenses.', 'images': photos}, ensure_ascii=False, indent=2), encoding='utf-8')
