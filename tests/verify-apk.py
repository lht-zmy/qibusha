#!/usr/bin/env python3
"""七步杀 APK 交付核验：只使用 Python 标准库，不依赖本机 Android SDK。"""
import argparse
import struct
import sys
import zipfile
from pathlib import Path

NO_INDEX = 0xFFFFFFFF


def u16(data, offset):
    return struct.unpack_from('<H', data, offset)[0]


def u32(data, offset):
    return struct.unpack_from('<I', data, offset)[0]


def length8(data, offset):
    first = data[offset]
    if first & 0x80:
        return ((first & 0x7F) << 8) | data[offset + 1], offset + 2
    return first, offset + 1


def length16(data, offset):
    first = u16(data, offset)
    if first & 0x8000:
        return ((first & 0x7FFF) << 16) | u16(data, offset + 2), offset + 4
    return first, offset + 2


def string_pool(data, offset):
    assert u16(data, offset) == 0x0001, 'missing AXML string pool'
    header_size = u16(data, offset + 2)
    chunk_size = u32(data, offset + 4)
    count = u32(data, offset + 8)
    flags = u32(data, offset + 16)
    strings_start = u32(data, offset + 20)
    offsets = [u32(data, offset + header_size + i * 4) for i in range(count)]
    utf8 = bool(flags & 0x100)
    result = []
    for item in offsets:
        pos = offset + strings_start + item
        if utf8:
            _, pos = length8(data, pos)  # UTF-16 length, not needed for decoding
            byte_len, pos = length8(data, pos)
            result.append(data[pos:pos + byte_len].decode('utf-8', 'replace'))
        else:
            char_len, pos = length16(data, pos)
            result.append(data[pos:pos + char_len * 2].decode('utf-16le', 'replace'))
    return result, offset + chunk_size


def axml_attributes(data):
    """Yield (element_name, {attribute_name: (data_type, data, raw_value)})."""
    strings, pos = string_pool(data, 8)
    while pos + 8 <= len(data):
        chunk_type = u16(data, pos)
        chunk_size = u32(data, pos + 4)
        if chunk_size < 8 or pos + chunk_size > len(data):
            raise AssertionError('invalid AXML chunk at %d' % pos)
        if chunk_type == 0x0102:  # RES_XML_START_ELEMENT_TYPE
            ext = pos + 16
            name_index = u32(data, ext + 4)
            attr_start = u16(data, ext + 8)
            attr_size = u16(data, ext + 10)
            attr_count = u16(data, ext + 12)
            attrs = {}
            cursor = ext + attr_start
            for i in range(attr_count):
                item = cursor + i * attr_size
                attr_name = strings[u32(data, item + 4)]
                raw_index = u32(data, item + 8)
                data_type = data[item + 15]
                value = u32(data, item + 16)
                raw = strings[raw_index] if raw_index != NO_INDEX else None
                attrs[attr_name] = (data_type, value, raw)
            yield strings[name_index], attrs
        pos += chunk_size


def uleb(data, offset):
    value = 0
    shift = 0
    while True:
        byte = data[offset]
        offset += 1
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value, offset
        shift += 7
        if shift > 35:
            raise AssertionError('invalid ULEB128')


def dex_activity_code(data, descriptor):
    """Return MainActivity method names/code units plus resolved method/field ids."""
    strings = []
    string_count, string_off = u32(data, 56), u32(data, 60)
    for i in range(string_count):
        pos = u32(data, string_off + i * 4)
        _, pos = uleb(data, pos)
        end = data.index(0, pos)
        strings.append(data[pos:end].decode('utf-8', 'replace'))
    type_count, type_off = u32(data, 64), u32(data, 68)
    types = [strings[u32(data, type_off + i * 4)] for i in range(type_count)]
    method_count, method_off = u32(data, 88), u32(data, 92)
    methods = []
    for i in range(method_count):
        pos = method_off + i * 8
        methods.append((types[u16(data, pos)], strings[u32(data, pos + 4)]))
    field_count, field_off = u32(data, 80), u32(data, 84)
    fields = []
    for i in range(field_count):
        pos = field_off + i * 8
        fields.append((types[u16(data, pos)], strings[u32(data, pos + 4)]))

    class_count, class_off = u32(data, 96), u32(data, 100)
    class_data = None
    for i in range(class_count):
        pos = class_off + i * 32
        if types[u32(data, pos)] == descriptor:
            class_data = u32(data, pos + 24)
            break
    if not class_data:
        return [], [], methods, fields
    pos = class_data
    counts = []
    for _ in range(4):
        value, pos = uleb(data, pos)
        counts.append(value)
    for count in counts[:2]:
        for _ in range(count):
            _, pos = uleb(data, pos)
            _, pos = uleb(data, pos)
    names, units = [], []
    for count in counts[2:]:
        method_index = 0
        for _ in range(count):
            diff, pos = uleb(data, pos)
            method_index += diff
            _, pos = uleb(data, pos)  # access flags
            code_off, pos = uleb(data, pos)
            name = methods[method_index][1]
            names.append(name)
            if code_off:
                insn_size = u32(data, code_off + 12)
                start = code_off + 16
                units.extend(u16(data, start + j * 2) for j in range(insn_size))
    return names, units, methods, fields


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('apk', type=Path)
    parser.add_argument('--src', type=Path, default=Path(__file__).resolve().parents[1] / 'src')
    args = parser.parse_args()
    apk = args.apk.resolve()
    src = args.src.resolve()
    passed = 0
    failed = []

    def check(name, condition, detail=''):
        nonlocal passed
        if condition:
            passed += 1
            print('[PASS] %s%s' % (name, (' — ' + detail) if detail else ''))
        else:
            failed.append(name + ((' — ' + detail) if detail else ''))
            print('[FAIL] %s%s' % (name, (' — ' + detail) if detail else ''))

    check('APK 文件存在且体积合理', apk.is_file() and apk.stat().st_size > 1_000_000,
          '%s bytes' % (apk.stat().st_size if apk.exists() else 0))
    with zipfile.ZipFile(apk) as zf:
        names = set(zf.namelist())
        check('ZIP/CRC 完整', zf.testzip() is None, '%d entries' % len(names))
        required = {'AndroidManifest.xml', 'classes.dex', 'assets/public/index.html'}
        check('APK 核心文件齐备', required.issubset(names))

        elements = list(axml_attributes(zf.read('AndroidManifest.xml')))
        activities = [attrs for name, attrs in elements if name == 'activity']
        orientations = [attrs.get('screenOrientation') for attrs in activities
                        if 'screenOrientation' in attrs]
        check('主 Activity 锁定 sensorLandscape(0x6)',
              any(v and v[0] == 0x10 and v[1] == 0x6 for v in orientations),
              repr(orientations))
        applications = [attrs for name, attrs in elements if name == 'application']
        check('禁止 HTTP 明文', bool(applications) and
              applications[0].get('usesCleartextTraffic', (0, 1, None))[1] == 0)
        check('应用图标已写入 Manifest', bool(applications) and
              applications[0].get('icon', (0, 0, None))[1] != 0)

        dex_names = sorted(
            name for name in names
            if name == 'classes.dex' or
            (name.startswith('classes') and name.endswith('.dex') and
             name[len('classes'):-len('.dex')].isdigit())
        )
        dex_name = 'not found'
        method_names, code_units, dex_methods, dex_fields = [], [], [], []
        for candidate in dex_names:
            result = dex_activity_code(
                zf.read(candidate), 'Lcom/qibusha/game/MainActivity;')
            if result[0]:
                dex_name = candidate
                method_names, code_units, dex_methods, dex_fields = result
                break
        check('MainActivity 已编译且含 onCreate/onWindowFocusChanged',
              'onCreate' in method_names and 'onWindowFocusChanged' in method_names,
              dex_name + ': ' + ','.join(method_names))

        def method_called(owner, name):
            indices = {i for i, item in enumerate(dex_methods) if item == (owner, name)}
            return any(unit in indices for unit in code_units)

        def field_used(owner, name):
            indices = {i for i, item in enumerate(dex_fields) if item == (owner, name)}
            return any(unit in indices for unit in code_units)

        check('MainActivity 调用 setDecorFitsSystemWindows',
              method_called('Landroid/view/Window;', 'setDecorFitsSystemWindows'))
        check('MainActivity 调用 WindowInsetsController.hide',
              method_called('Landroid/view/WindowInsetsController;', 'hide'))
        check('MainActivity 调用旧版 setSystemUiVisibility',
              method_called('Landroid/view/View;', 'setSystemUiVisibility'))
        check('MainActivity 设置刘海 shortEdges 字段',
              field_used('Landroid/view/WindowManager$LayoutParams;',
                         'layoutInDisplayCutoutMode'))

        for density in ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']:
            check('图标资源 ' + density,
                  ('res/mipmap-%s-v4/ic_launcher.png' % density) in names and
                  ('res/mipmap-%s-v4/ic_launcher_foreground.png' % density) in names)
        check('自适应图标 XML 齐备',
              'res/mipmap-anydpi-v26/ic_launcher.xml' in names and
              'res/mipmap-anydpi-v26/ic_launcher_round.xml' in names)

        compare = [
            'index.html', 'css/rebuild.css', 'js/main.js', 'js/ui/input.js',
            'js/ui/render.js', 'js/ui/skill-ux.js',
            'js/engine/rng.js', 'js/engine/core.js', 'js/engine/cards.js', 'js/engine/skills.js',
            'js/fx/visual.js', 'js/ai/ai.js',
            'js/economy/ledger.js', 'js/ui/shop.js',
            'js/ui/display-resolver.js', 'js/ui/cardback-fx.js',
            'js/ui/ui-router.js', 'js/ui/school.js', 'js/ui/action-fx.js',
            'js/data/economy.json', 'js/data/achievement.json',
            'js/data/cosmetic.json', 'js/data/hero-pricing.json',
            'js/data/main-menu.json', 'js/data/school-lessons.json',
            'js/data/identity-quota.json', 'js/data/board-layouts.json',
            'js/data/mrs-glossary.json', 'js/data/mrs-atoms.json',
            'js/data/rules_spec.json', 'js/data/rules_cases.json', 'js/data/quiz_60.json',
            'css/shop.css',
            'assets/fonts/qbs-serif-900.woff2', 'assets/fonts/qbs-serif-700.woff2',
            'assets/fonts/qbs-serif-400.woff2', 'assets/fonts/qbs-sans-700.woff2',
            'assets/fonts/qbs-sans-400.woff2', 'assets/fonts/qbs-num-700.woff2',
            'assets/table/table-scene.jpg', 'assets/ui/hall-scene.jpg'
        ]
        cardfaces = sorted((src / 'assets' / 'cardfaces').glob('*'))
        check('新卡面插画与统一浮雕框齐备（21 JPG + 1 SVG）',
              len(cardfaces) == 22 and sum(1 for f in cardfaces if f.suffix == '.jpg') == 21 and
              (src / 'assets' / 'cardfaces' / 'frame-emboss.svg').is_file())
        compare += ['assets/cardfaces/' + f.name for f in cardfaces]
        cardbacks = sorted((src / 'assets' / 'cardbacks').glob('*'))
        check('新卡背图案与 manifest 齐备（19 JPG + manifest）',
              len(cardbacks) == 20 and sum(1 for f in cardbacks if f.suffix == '.jpg') == 19 and
              (src / 'assets' / 'cardbacks' / 'manifest.json').is_file())
        compare += ['assets/cardbacks/' + f.name for f in cardbacks]
        for rel in compare:
            packed = 'assets/public/' + rel
            local = src / rel
            check('APK 已打入最新 ' + rel,
                  packed in names and local.is_file() and zf.read(packed) == local.read_bytes())
        index = zf.read('assets/public/index.html').decode('utf-8')
        check('正式页面启用重构样式', 'css/rebuild.css' in index)

    print('\nSUMMARY: PASS=%d FAIL=%d' % (passed, len(failed)))
    if failed:
        for item in failed:
            print('BLOCKER: ' + item)
        return 1
    print('RESULT: PASS')
    return 0


if __name__ == '__main__':
    sys.exit(main())
