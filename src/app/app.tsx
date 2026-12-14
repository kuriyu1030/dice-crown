/** 画面の切り替えと設定の保持 */
import { useEffect, useState } from 'preact/hooks';
import { CPU_LEVEL_NAME, type CpuLevel } from '../ai/cpu.ts';
import { audio } from './audio.ts';
import { GameView } from './game/GameView.tsx';
import { timelineFromEvents, type GameHost } from './game/host.ts';
import { LocalHost, newSeries } from './game/local-host.ts';
import { applyUpdate, onUpdateReady } from './pwa.ts';
import { HistoryScreen } from './screens/HistoryScreen.tsx';
import { Home } from './screens/Home.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { CpuSetup, FriendSetup, type SideChoice } from './screens/Setup.tsx';
import {
  clearSave,
  loadHistory,
  loadSave,
  loadSettings,
  loadTutorial,
  saveSettings,
  type HistoryItem,
  type SavedGame,
  type SeriesInfo,
  type Settings,
} from './storage.ts';
import { FinalScreen, LessonScreen, RecordScreen, TutorialMenu } from './tutorial/TutorialScreens.tsx';
import { ReplayView } from './ui/ReplayView.tsx';

type Screen =
  | { k: 'home' }
  | { k: 'cpu' }
  | { k: 'friend' }
  | { k: 'settings'; back: Screen }
  | { k: 'history' }
  | { k: 'replay'; item: HistoryItem }
  | { k: 'game'; host: GameHost; title: string }
  | { k: 'tutorial' }
  | { k: 'lesson'; index: number }
  | { k: 'final' }
  | { k: 'record'; back: Screen };

export function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [screen, setScreen] = useState<Screen>({ k: 'home' });
  const [save, setSave] = useState<SavedGame | null>(() => loadSave());
  const [updateReady, setUpdateReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => onUpdateReady(setUpdateReady), []);
  useEffect(() => {
    audio.setVolumes(settings.se, settings.bgm);
    document.documentElement.classList.toggle('reduce-motion', settings.reduceMotion);
  }, [settings]);
  useEffect(() => {
    audio.setBgmWanted(screen.k === 'game' || screen.k === 'lesson' || screen.k === 'final');
  }, [screen.k]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(id);
  }, [notice]);

  // 端末の「戻る」操作でタイトルへ（対局は保存済みなので再開できる）
  useEffect(() => {
    if (screen.k === 'home') return;
    history.pushState({ dc: screen.k }, '');
    const onPop = () => goHome();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // 画面の種類が変わったときだけ登録し直す
  }, [screen.k]);

  const changeSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  function goHome(): void {
    setScreen((cur) => {
      if (cur.k === 'game') cur.host.dispose();
      if (cur.k === 'settings' && cur.back.k === 'game') cur.back.host.dispose();
      return { k: 'home' };
    });
    setSave(loadSave());
  }

  function startLocal(mode: 'hotseat' | 'cpu', series: SeriesInfo, level?: CpuLevel, resume?: SavedGame): void {
    audio.unlock();
    let host: LocalHost;
    try {
      host = new LocalHost({
        mode,
        series,
        level,
        resume,
        rotate: () => loadSettings().rotateHotseat,
        onRematch: (next) => {
          setScreen((cur) => {
            if (cur.k === 'game') cur.host.dispose();
            return cur;
          });
          startLocal(mode, next, level);
        },
      });
    } catch {
      clearSave();
      setSave(null);
      setNotice('保存されていた対局を読み込めませんでした（ルールの版が違う可能性があります）。');
      setScreen({ k: 'home' });
      return;
    }
    const title = mode === 'cpu' ? `CPU対戦（${CPU_LEVEL_NAME[level ?? 'standard']}）` : '同じ端末で対戦';
    setScreen({ k: 'game', host, title });
  }

  const startCpu = (level: CpuLevel, side: SideChoice) => {
    const series = newSeries(['あなた', `CPU（${CPU_LEVEL_NAME[level]}）`]);
    if (side === 'first') series.first = 0;
    if (side === 'second') series.first = 1;
    startLocal('cpu', series, level);
  };

  let body;
  switch (screen.k) {
    case 'home':
      body = (
        <Home
          save={save}
          updateReady={updateReady}
          onlineAvailable={false}
          onTutorial={() => setScreen(loadTutorial().done.length === 0 ? { k: 'lesson', index: 0 } : { k: 'tutorial' })}
          onCpu={() => setScreen({ k: 'cpu' })}
          onFriend={() => setScreen({ k: 'friend' })}
          onResume={() => save && startLocal(save.mode, save.series, save.level, save)}
          onHistory={() => setScreen({ k: 'history' })}
          onSettings={() => setScreen({ k: 'settings', back: { k: 'home' } })}
          onUpdate={() => applyUpdate()}
        />
      );
      break;
    case 'cpu':
      body = <CpuSetup onStart={startCpu} onBack={goHome} />;
      break;
    case 'tutorial':
      body = (
        <TutorialMenu
          onLesson={(index) => setScreen({ k: 'lesson', index })}
          onFinal={() => setScreen({ k: 'final' })}
          onRecord={() => setScreen({ k: 'record', back: { k: 'tutorial' } })}
          onCpu={() => setScreen({ k: 'cpu' })}
          onBack={goHome}
        />
      );
      break;
    case 'lesson':
      body = (
        <LessonScreen
          index={screen.index}
          settings={settings}
          onIndex={(index) => setScreen({ k: 'lesson', index })}
          onMenu={() => setScreen({ k: 'tutorial' })}
          onFinal={() => setScreen({ k: 'final' })}
          onSettings={() => setScreen({ k: 'settings', back: screen })}
        />
      );
      break;
    case 'final':
      body = (
        <FinalScreen
          settings={settings}
          onMenu={() => setScreen({ k: 'tutorial' })}
          onRecord={() => setScreen({ k: 'record', back: { k: 'final' } })}
          onCpu={() => setScreen({ k: 'cpu' })}
          onSettings={() => setScreen({ k: 'settings', back: screen })}
        />
      );
      break;
    case 'record':
      body = <RecordScreen settings={settings} onClose={() => setScreen(screen.back)} />;
      break;
    case 'friend':
      body = <FriendSetup onHotseat={(names) => startLocal('hotseat', newSeries(names))} onBack={goHome} />;
      break;
    case 'settings':
      body = (
        <SettingsScreen
          settings={settings}
          onChange={changeSettings}
          onBack={() => setScreen(screen.back)}
          onErased={() => {
            const s = loadSettings();
            setSettings(s);
            setSave(null);
            setNotice('この端末のデータを消しました。');
          }}
        />
      );
      break;
    case 'history':
      body = <HistoryScreen items={loadHistory()} onOpen={(item) => setScreen({ k: 'replay', item })} onBack={goHome} />;
      break;
    case 'replay': {
      const h = screen.item;
      let tl;
      try {
        tl = timelineFromEvents(h.matchId, h.config, h.events);
      } catch {
        tl = null;
      }
      body = tl ? (
        <ReplayView
          timeline={tl}
          index={0}
          names={h.names}
          view={h.mySide ?? 0}
          settings={settings}
          title="対局の再生"
          onClose={() => setScreen({ k: 'history' })}
        />
      ) : (
        <main class="screen">
          <div class="screen-inner">
            <p>この対局は再生できません（ルールの版が違います）。</p>
            <button type="button" class="btn" onClick={() => setScreen({ k: 'history' })}>
              戻る
            </button>
          </div>
        </main>
      );
      break;
    }
    case 'game':
      body = (
        <GameView
          key={screen.host.state.matchId}
          host={screen.host}
          settings={settings}
          title={screen.title}
          onExit={goHome}
          onOpenSettings={() => setScreen({ k: 'settings', back: screen })}
        />
      );
      break;
  }
  return (
    <>
      {body}
      {notice && (
        <div class="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
