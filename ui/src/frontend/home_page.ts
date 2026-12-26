// Copyright (C) 2018 The Android Open Source Project
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import './home_page.scss';
import m from 'mithril';
import {
  channelChanged,
  getCurrentChannel,
  getNextChannel,
  setChannel,
} from '../core/channels';
import {AppImpl} from '../core/app_impl';
import {Anchor} from '../widgets/anchor';
import {Button, ButtonVariant} from '../widgets/button';
import {Intent} from '../widgets/common';
import {HotkeyGlyphs, Keycap} from '../widgets/hotkey_glyphs';
import {Switch} from '../widgets/switch';
import {AI_ASSISTANT_OPEN_COMMAND} from './topbar';
import {Stack} from '../widgets/stack';
import {MiddleEllipsis} from '../widgets/middle_ellipsis';
import {Icons} from '../base/semantic_icons';
import {Icon} from '../widgets/icon';
import {classNames} from '../base/classnames';
import {Router} from '../core/router';
import {DISCORD_URL} from '../public/utils';
import {
  type KeyboardLayoutMap,
  nativeKeyboardLayoutMap,
  NotSupportedError,
} from '../base/keyboard_layout_map';
import {Spinner} from '../widgets/spinner';
import {KeyMapping} from '../base/wasd_key_mapping';
import {
  deleteCachedTrace,
  getRecentCachedTraces,
  type CachedTraceEntry,
} from '../core/cache_manager';
import {formatBytesSi} from '../base/bytes_format';

export class HomePage implements m.ClassComponent {
  view() {
    return m(
      '.pf-home-page',
      m(
        '.pf-home-page__center',
        m('header.pf-home-page__title', [
          m('h1', 'SmartPerfetto'),
          m('p', 'Android trace analysis'),
          m(
            'svg',
            {
              'viewBox': '0 0 320 108',
              'aria-hidden': 'true',
              'fill': 'none',
              'stroke-linecap': 'round',
              'stroke-width': 7,
            },
            [
              m('path', {
                stroke: '#77a9ff',
                d: 'M8 27h36m13 0h90m12 0h20m12 0h74m12 0h40',
              }),
              m('path', {
                stroke: '#50d5c4',
                d: 'M32 41h80m14 0h21m44 0h33m11 0h30M57 55h45m89 0h15',
              }),
              m('path', {
                stroke: '#ffbd71',
                d: 'M5 73h67m13 0h43m13 0h114m12 0h48M148 87h19m12 0h60',
              }),
              m('path', {
                'stroke': '#fff',
                'stroke-width': 1,
                'd': 'M214 10v88',
              }),
              m('circle', {fill: '#fff', cx: 214, cy: 10, r: 3}),
            ],
          ),
        ]),
        m(Hints),
        m(ChannelSelect),
      ),
    );
  }
}

class ChannelSelect implements m.ClassComponent {
  view() {
    const showAutopush = getCurrentChannel() === 'autopush';
    const channels = showAutopush
      ? ['stable', 'canary', 'autopush']
      : ['stable', 'canary'];

    return m(
      '.pf-channel-select',
      m('.pf-channel-select__text', 'UI channel'),
      m(
        'fieldset.pf-channel-select__switch',
        {'aria-label': 'UI channel'},
        ...channels.map((channel) => {
          const checked = getNextChannel() === channel ? '[checked=true]' : '';
          return [
            m(`input[type=radio][name=chan][id=chan_${channel}]${checked}`, {
              onchange: () => {
                setChannel(channel);
              },
            }),
            m(`label[for=chan_${channel}]`, channel),
          ];
        }),
      ),
      m(
        '.pf-channel-select__reload-hint',
        {
          className: classNames(
            channelChanged() && 'pf-channel-select__reload-hint--visible',
          ),
        },
        m(
          '.pf-channel-select__reload-hint-text',
          'You need to reload the page for the changes to have effect',
        ),
        m(Button, {
          label: 'Reload',
          icon: 'refresh',
          variant: ButtonVariant.Filled,
          intent: Intent.Danger,
          onclick: () => window.location.reload(),
        }),
      ),
    );
  }
}

// A fallback keyboard map based on the QWERTY keymap. Converts keyboard event
// codes to their associated glyphs on an English QWERTY keyboard.
class EnglishQwertyKeyboardLayoutMap implements KeyboardLayoutMap {
  get(code: string): string {
    // Converts 'KeyX' -> 'x'
    return code.replace(/^Key([A-Z])$/, '$1').toLowerCase();
  }
}

class Hints implements m.ClassComponent {
  private keyMap?: KeyboardLayoutMap;

  oninit() {
    nativeKeyboardLayoutMap()
      .then((keyMap: KeyboardLayoutMap) => {
        this.keyMap = keyMap;
        m.redraw();
      })
      .catch((e) => {
        if (
          e instanceof NotSupportedError ||
          String(e).includes('SecurityError')
        ) {
          // Keyboard layout is unavailable. Fall back to English QWERTY.
          this.keyMap = new EnglishQwertyKeyboardLayoutMap();
          m.redraw();
        } else {
          throw e;
        }
      });
  }

  private codeToKeycap(code: string): m.Children {
    if (this.keyMap) {
      return m(Keycap, this.keyMap.get(code)?.toUpperCase());
    } else {
      return m(Keycap, m(Spinner));
    }
  }

  view() {
    const themeSetting = AppImpl.instance.settings.get<string>('theme');
    const isDarkMode = themeSetting?.get() === 'dark';

    return m(
      '.pf-home-page__hints',
      m('nav.pf-home-page__actions', {'aria-label': 'Quick start'}, [
        m(
          'button',
          {
            onclick: () =>
              AppImpl.instance.commands.runCommand('dev.perfetto.OpenTrace'),
          },
          [
            m(Icon, {'icon': 'folder_open', 'aria-hidden': 'true'}),
            'Open trace',
          ],
        ),
        m(
          'button',
          {
            onclick: () => Router.navigate('#!/record'),
          },
          [
            m(Icon, {'icon': 'fiber_smart_record', 'aria-hidden': 'true'}),
            'Record new trace',
          ],
        ),
        AppImpl.instance.commands.hasCommand(AI_ASSISTANT_OPEN_COMMAND) &&
          m(
            'button',
            {
              onclick: () =>
                AppImpl.instance.commands.runCommand(AI_ASSISTANT_OPEN_COMMAND),
            },
            [
              m(Icon, {'icon': 'auto_awesome', 'aria-hidden': 'true'}),
              'AI conversation',
            ],
          ),
      ]),
      m(RecentTraces),
      // Keyboard shortcuts section
      m(
        '.pf-home-page__section',
        m('.pf-home-page__section-title', 'Shortcuts'),
        m(
          '.pf-home-page__section-content',
          m(
            '.pf-home-page__shortcut',
            m('span.pf-home-page__shortcut-label', 'Find tracks'),
            m(HotkeyGlyphs, {hotkey: 'Mod+P'}),
          ),
          m(
            '.pf-home-page__shortcut',
            m('span.pf-home-page__shortcut-label', 'Navigate timeline'),
            m(
              Stack,
              {inline: true, spacing: 'small', orientation: 'horizontal'},
              [
                this.codeToKeycap(KeyMapping.KEY_ZOOM_IN),
                this.codeToKeycap(KeyMapping.KEY_PAN_LEFT),
                this.codeToKeycap(KeyMapping.KEY_ZOOM_OUT),
                this.codeToKeycap(KeyMapping.KEY_PAN_RIGHT),
              ],
            ),
          ),
          m(
            '.pf-home-page__shortcut',
            m('span.pf-home-page__shortcut-label', 'Commands'),
            m(HotkeyGlyphs, {hotkey: '!Mod+Shift+P'}),
          ),
        ),
      ),
      // Centered links below the cards
      m(
        '.pf-home-page__links',
        m(
          Anchor,
          {
            href: 'https://perfetto.dev/docs/visualization/perfetto-ui',
            icon: Icons.ExternalLink,
            target: '_blank',
          },
          'Getting started',
        ),
        m('.pf-home-page__links-separator'),
        m(
          Anchor,
          {
            href: DISCORD_URL,
            icon: Icons.ExternalLink,
            target: '_blank',
          },
          'Ask on Discord',
        ),
        m('.pf-home-page__links-separator'),
        m(Switch, {
          label: 'Dark mode',
          checked: isDarkMode,
          onchange: (e) => {
            themeSetting?.set(
              (e.target as HTMLInputElement).checked ? 'dark' : 'light',
            );
          },
        }),
      ),
    );
  }
}

function RecentTraces(): m.Component {
  let recentTraces: ReadonlyArray<CachedTraceEntry> = [];
  let loading = true;
  const MAX_RECENT_TRACES = 5;

  function reloadTraces() {
    getRecentCachedTraces().then((traces) => {
      recentTraces = traces.slice(0, MAX_RECENT_TRACES);
      loading = false;
      m.redraw();
    });
  }

  reloadTraces();

  return {
    view() {
      if (loading || recentTraces.length === 0) {
        return null;
      }

      return m(
        '.pf-home-page__section',
        m('.pf-home-page__section-title', 'Recently opened traces'),
        m(
          '.pf-home-page__section-content',
          m(
            Stack,
            recentTraces.map((trace) => {
              return m(
                '.pf-home-page__item',
                m('a', {href: `#!/?local_cache_key=${trace.uuid}`}, [
                  m(Icon, {icon: 'description'}),
                  m(MiddleEllipsis, {
                    text: trace.title,
                    endChars: 16,
                    className: 'pf-home-page__item-title',
                  }),
                  trace.sizeBytes !== undefined &&
                    m(
                      'span.pf-home-page__item-details',
                      formatBytesSi(trace.sizeBytes),
                    ),
                ]),
                m(Button, {
                  icon: 'close',
                  variant: ButtonVariant.Minimal,
                  title: 'Remove from cache',
                  onclick: async (e: Event) => {
                    e.stopPropagation();
                    if (
                      window.confirm(
                        'Are you sure you want to remove this trace?',
                      )
                    ) {
                      await deleteCachedTrace(trace.uuid);
                      reloadTraces();
                    }
                  },
                }),
              );
            }),
          ),
        ),
      );
    },
  };
}
