#!/usr/bin/env python3
"""Idempotently add landscape immersive behaviour to Capacitor MainActivity."""
import argparse
import re
from pathlib import Path

MARKER = 'qbsApplyImmersive'
BLOCK = r'''

  // QBS immersive sticky: restored after create, resume and window-focus changes.
  private void qbsApplyImmersive() {
    if (android.os.Build.VERSION.SDK_INT >= 28) {
      android.view.WindowManager.LayoutParams params = getWindow().getAttributes();
      params.layoutInDisplayCutoutMode =
          android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      getWindow().setAttributes(params);
    }
    if (android.os.Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      android.view.WindowInsetsController controller = getWindow().getInsetsController();
      if (controller != null) {
        controller.hide(android.view.WindowInsets.Type.statusBars()
            | android.view.WindowInsets.Type.navigationBars());
        controller.setSystemBarsBehavior(
            android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
      }
    } else {
      getWindow().getDecorView().setSystemUiVisibility(
          android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
          | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
          | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
  }

  @Override
  public void onCreate(android.os.Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    qbsApplyImmersive();
  }

  @Override
  public void onResume() {
    super.onResume();
    qbsApplyImmersive();
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) qbsApplyImmersive();
  }
'''
REQUIRED = [
    'setDecorFitsSystemWindows(false)',
    'WindowInsetsController',
    'LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES',
    'SYSTEM_UI_FLAG_IMMERSIVE_STICKY',
    'public void onResume()',
    'onWindowFocusChanged',
]


def patch(path: Path) -> str:
    if not path.is_file():
        raise RuntimeError('MainActivity.java not found: %s' % path)
    source = path.read_text(encoding='utf-8')
    if MARKER in source:
        missing = [item for item in REQUIRED if item not in source]
        if missing:
            raise RuntimeError('partial immersive patch, missing: %s' % ', '.join(missing))
        return 'already patched'
    if not re.search(r'public\s+class\s+MainActivity\s+extends\s+BridgeActivity', source):
        raise RuntimeError('unsupported MainActivity declaration')
    if re.search(r'\bonCreate\s*\(|\bonResume\s*\(|\bonWindowFocusChanged\s*\(', source):
        raise RuntimeError('custom lifecycle methods require a manual immersive merge')
    close = source.rfind('}')
    if close < 0:
        raise RuntimeError('MainActivity closing brace not found')
    patched = source[:close].rstrip() + BLOCK + '\n}\n'
    for item in REQUIRED:
        if item not in patched:
            raise RuntimeError('internal patch assertion failed: %s' % item)
    path.write_text(patched, encoding='utf-8')
    return 'patch installed'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('main_activity', type=Path)
    args = parser.parse_args()
    print('Android immersive: ' + patch(args.main_activity))


if __name__ == '__main__':
    main()
