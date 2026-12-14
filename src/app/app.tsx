/** 画面の切り替えと設定の保持 */
import { useEffect, useState } from 'preact/hooks';
import { CPU_LEVEL_NAME, type CpuLevel } from '../ai/cpu.ts';
import { audio } from './audio.ts';
import { GameView } from './game/GameView.tsx';
import { timelineFromEvents, type GameHost } from './game/host.ts';
import { LocalHost, newSeries } from './game/local-host.ts';
import { codeFromHash, health } from './net/api.ts';
import { OnlineHost } from './net/online-host.ts';
import { listSeats, loadSeat, type SeatRecord } from './net/seats.ts';
import { applyUpdate, onUpdateReady } from './pwa.ts';
import { HistoryScreen } from './screens/HistoryScreen.tsx';
import { Home } from './screens/Home.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { OnlineSetup, RoomScreen } from './screens/OnlineScreens.tsx';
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
  | { k: 'record'; back: Screen }
  | { k: 'online'; code?: string }
  | { k: 'room'; host: OnlineHost };

/** 画面を離れるときに片付ける対局（設定画面から戻る先も含む） */
function disposeScreen(s: Screen): void {
  if (s.k === 'game' || s.k === 'room') s.host.dispose();
  if (s.k === 'settings') disposeScreen(s.back);
}

/** 招待リンク（#join=コード）で開かれたら、そのコードを取り出してURLから消す */
function takeInviteCode(): string | null {
  const code = codeFromHash(location.hash);
  if (code) history.replaceState(null, '', location.pathname + location.search);
  return code;
}

export function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [screen, setScreen] = useState<Screen>(() => {
    const code = takeInviteCode();
    if (!code) return { k: 'home' };
    const seat = loadSeat(code);
    return seat && seat.expiresAt > Date.now() ? { k: 'room', host: new OnlineHost(seat) } : { k: 'online', code };
  });
  const [online, setOnline] = useState(false);
  const [seats, setSeats] = useState<SeatRecord[]>(() => listSeats());
  const [save, setSave] = useState<SavedGame | null>(() => loadSave());
  const [updateReady, setUpdateReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => onUpdateReady(setUpdateReady), []);
  // オンライン対戦が使えるか（使えなくても端末内の対戦はそのまま遊べる）
  useEffect(() => {
    let alive = true;
    void health().then((r) => alive && setOnline(r.ok && r.data.online));
    return () => {
      alive = false;
    };
  }, []);
  // アプリを開いたまま招待リンクを開いたとき
  useEffect(() => {
    const onHash = () => {
      const code = takeInviteCode();
      if (code) openRoom(code);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    audio.setVolumes(settings.se, settings.bgm);
    document.documentElement.classList.toggle('reduce-motion', settings.reduceMotion);
  }, [settings]);
  useEffect(() => {
    audio.setBgmWanted(screen.k === 'game' || screen.k === 'lesson' || screen.k === 'final' || (screen.k === 'room' && !!screen.host.room?.match));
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
      disposeScreen(cur);
      return { k: 'home' };
    });
    setSave(loadSave());
    setSeats(listSeats());
  }

  function enterRoom(rec: SeatRecord): void {
    audio.unlock();
    setScreen((cur) => {
      disposeScreen(cur);
      return { k: 'room', host: new OnlineHost(rec) };
    });
  }

  function openRoom(code: string): void {
    const seat = loadSeat(code);
    if (seat && seat.expiresAt > Date.now()) enterRoom(seat);
    else
      setScreen((cur) => {
        disposeScreen(cur);
        return { k: 'online', code };
      });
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
          onlineAvailable={online}
          roomCode={seats[0]?.code ?? null}
          onRoom={() => seats[0] && enterRoom(seats[0])}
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
      body = <FriendSetup onHotseat={(names) => startLocal('hotseat', newSeries(names))} onOnline={() => setScreen({ k: 'online' })} onBack={goHome} />;
      break;
    case 'online':
      body = (
        <OnlineSetup
          initialCode={screen.code}
          name={settings.onlineName}
          onName={(onlineName) => changeSettings({ ...loadSettings(), ...settings, onlineName })}
          onEnter={enterRoom}
          onBack={goHome}
        />
      );
      break;
    case 'room':
      body = <RoomScreen host={screen.host} settings={settings} onExit={goHome} onOpenSettings={() => setScreen({ k: 'settings', back: screen })} />;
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
