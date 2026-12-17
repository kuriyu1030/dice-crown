import { useEffect, useState } from 'preact/hooks';
import { GameView } from '../game/GameView.tsx';
import type { Settings } from '../storage.ts';
import { LessonHost } from './lesson-host.ts';

export function TutorialScreen(props: { settings: Settings; onDone(): void; onQuit(): void }) {
  const [host] = useState(() => new LessonHost({ done: props.onDone, quit: props.onQuit }));
  const [, bump] = useState(0);
  useEffect(() => {
    const off = host.subscribe(() => bump((x) => x + 1));
    return () => {
      off();
      host.dispose();
    };
  }, [host]);
  return <GameView host={host} settings={{ ...props.settings, threats: true, confirmMove: false }} title="遊び方" coach={host.coach()} onExit={props.onQuit} onOpenSettings={() => {}} />;
}
