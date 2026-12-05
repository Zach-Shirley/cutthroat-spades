import { useEffect, useMemo, useState } from "react";
import type { Difficulty } from "./bots/bots";
import { DEFAULT_RULES, TARGET_OPTIONS, normalizeRules, type HouseRules } from "./engine/game";
import { CardDefs, PlayingCard, SuitIcon } from "./ui/Card";
import type { TableModel } from "./ui/model";
import { Dialog } from "./ui/panels";
import { RecordDialog, useRecord } from "./ui/stats";
import { load, save } from "./ui/storage";
import { Table } from "./ui/Table";
import { resetTips } from "./ui/coach";
import { getVolume, isMuted, onSoundChange, setMuted, setVolume, sfx } from "./ui/sound";
import { dailyLabel, dailyPlayed, dateKey } from "./ui/daily";
import { clearSoloGame, savedSoloGame, useLocalGame, type SoloSettings } from "./ui/useLocalGame";

type Screen = { name: "home" } | { name: "solo"; resume: boolean; daily?: string };

const SETTINGS_KEY = "cutthroat-spades.settings";
const SOLO_FLAG = "cutthroat-spades.inSolo";
const DEFAULT_SETTINGS: SoloSettings = { difficulty: "normal", rules: DEFAULT_RULES, playerName: "", pace: 1 };

function loadSettings(): SoloSettings {
  const s = load<Partial<SoloSettings>>(SETTINGS_KEY, {});
  return {
    difficulty: s.difficulty === "easy" || s.difficulty === "hard" ? s.difficulty : "normal",
    rules: normalizeRules(s.rules),
    playerName: typeof s.playerName === "string" ? s.playerName.slice(0, 16) : "",
    pace: s.pace === 0.5 ? 0.5 : 1
  };
}

function initialScreen(): Screen {
  // A refresh during a solo game goes straight back to the table.
  if (sessionStorage.getItem(SOLO_FLAG) === "1" && savedSoloGame()) return { name: "solo", resume: true };
  return { name: "home" };
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [settings, setSettings] = useState<SoloSettings>(loadSettings);
  const [showRules, setShowRules] = useState(false);
  useEffect(() => save(SETTINGS_KEY, settings), [settings]);
  useEffect(() => {
    try {
      sessionStorage.setItem(SOLO_FLAG, screen.name === "solo" ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, [screen.name]);

  const goHome = () => {
    window.history.replaceState(null, "", window.location.pathname);
    setScreen({ name: "home" });
  };

  return (
    <>
      <CardDefs />
      {screen.name === "home" && (
        <Home
          settings={settings}
          setSettings={setSettings}
          onSolo={(resume, daily) => setScreen({ name: "solo", resume, daily })}
          onRules={() => setShowRules(true)}
        />
      )}
      {screen.name === "solo" && <SoloGame settings={settings} resume={screen.resume} daily={screen.daily} onExit={goHome} />}
      {showRules && <RulesDialog onClose={() => setShowRules(false)} />}
    </>
  );
}

// ------------------------------------------------------------------ home

function Home(props: { settings: SoloSettings; setSettings: (s: SoloSettings) => void; onSolo: (resume: boolean, daily?: string) => void; onRules: () => void }) {
  const { settings, setSettings } = props;
  const saved = useMemo(() => savedSoloGame(), []);
  const record = useRecord();
  const [showRecord, setShowRecord] = useState(false);
  const today = dateKey();
  const played = dailyPlayed(today);
  return (
    <div className="home">
      <div className="home-hero">
        <div className="hero-fan" aria-hidden="true">
          {[38, 51, 25].map((c, i) => (
            <PlayingCard key={c} card={c} className="hero-card" style={{ "--i": i } as React.CSSProperties} />
          ))}
        </div>
        <h1>
          Cutthroat Spades<span className="title-mark"><SuitIcon suit={3} size={30} /></span>
        </h1>
        <p className="tagline">Three players, no partners, 17 cards each. Bid your tricks, make them alone, and set the other two.</p>
      </div>

      <div className="home-panels two">
        <section className="panel">
          <h2>Play the bots</h2>
          {saved && (
            <button className="primary-btn wide" onClick={() => props.onSolo(true)}>
              Resume game <small>hand {saved.state.handNumber + 1} · {saved.difficulty}</small>
            </button>
          )}
          <DifficultyPicker value={settings.difficulty} onChange={(difficulty) => setSettings({ ...settings, difficulty })} />
          <label className="field">
            <span>Your name</span>
            <input value={settings.playerName} maxLength={16} placeholder="You" onChange={(e) => setSettings({ ...settings, playerName: e.target.value })} />
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.pace === 0.5} onChange={(e) => setSettings({ ...settings, pace: e.target.checked ? 0.5 : 1 })} />
            <span>Fast bots</span>
          </label>
          <button
            className={saved ? "secondary-btn wide" : "primary-btn wide"}
            onClick={() => {
              clearSoloGame();
              props.onSolo(false);
            }}
          >
            New game
          </button>
          <button
            className="secondary-btn wide"
            onClick={() => {
              clearSoloGame();
              props.onSolo(false, today);
            }}
          >
            Daily deal{played ? " (played today)" : ""} <small>{dailyLabel(today)}</small>
          </button>
          <button className="link-btn record-link" onClick={() => setShowRecord(true)}>
            Your record{record.games > 0 ? ` · ${record.wins} win${record.wins === 1 ? "" : "s"} in ${record.games}` : ""}
          </button>
        </section>

        <section className="panel">
          <h2>House rules</h2>
          <RulesEditor rules={settings.rules} onChange={(rules) => setSettings({ ...settings, rules })} />
          <button className="link-btn" onClick={props.onRules}>How to play</button>
        </section>
      </div>
      {showRecord && <RecordDialog onClose={() => setShowRecord(false)} />}
      <footer className="home-foot">
        <span>All rights reserved; source is public to read.</span>
        <a href="https://github.com/Zach-Shirley/cutthroat-spades" target="_blank" rel="noreferrer">GitHub</a>
      </footer>
    </div>
  );
}

const DIFFICULTY_INFO: Record<Difficulty, string> = {
  easy: "Bids roughly and takes tricks whenever it can.",
  normal: "Plays to its bid, dodges bags, and goes after a nil or a player close to being set.",
  hard: "Reads the bids, then plays out dozens of possible deals before every bid and every card."
};

function DifficultyPicker({ value, onChange, label = "Bot difficulty" }: { value: Difficulty; onChange: (d: Difficulty) => void; label?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="segmented" role="radiogroup" aria-label="Bot difficulty">
        {(["easy", "normal", "hard"] as const).map((d) => (
          <button key={d} role="radio" aria-checked={value === d} className={value === d ? "is-on" : ""} onClick={() => onChange(d)}>
            {d[0].toUpperCase() + d.slice(1)}
          </button>
        ))}
      </div>
      <small className="muted">{DIFFICULTY_INFO[value]}</small>
    </div>
  );
}

function RulesEditor({ rules, onChange, disabled }: { rules: HouseRules; onChange: (r: HouseRules) => void; disabled?: boolean }) {
  return (
    <div className="rules-editor">
      <div className="field">
        <span>Game ends at</span>
        <div className="segmented" role="radiogroup" aria-label="Target score">
          {TARGET_OPTIONS.map((t) => (
            <button key={t} role="radio" aria-checked={rules.targetScore === t} className={rules.targetScore === t ? "is-on" : ""} disabled={disabled} onClick={() => onChange({ ...rules, targetScore: t })}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={rules.nil} disabled={disabled} onChange={(e) => onChange({ ...rules, nil: e.target.checked })} />
        <span>Allow nil bids (±100)</span>
      </label>
      <div className="field">
        <span>Blind nil (±200)</span>
        <div className="segmented" role="radiogroup" aria-label="Blind nil">
          {([["off", "Off"], ["behind100", "Down 100+"], ["always", "Always"]] as const).map(([v, label]) => (
            <button key={v} role="radio" aria-checked={rules.blindNil === v} className={rules.blindNil === v ? "is-on" : ""} disabled={disabled || !rules.nil} onClick={() => onChange({ ...rules, blindNil: v })}>
              {label}
            </button>
          ))}
        </div>
        <small className="muted">{rules.nil ? 'Bid nil before looking at your cards. "Down 100+" means 100 or more behind the leader.' : "Needs nil bids: turn them on to use blind nil."}</small>
      </div>
    </div>
  );
}

function RulesDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to play" onClose={onClose} wide>
      <div className="rules-text">
        <p><strong>Players:</strong> three, every one for themselves. There are no partners and no shared tricks.</p>
        <p><strong>The deal:</strong> each player gets 17 cards. The 52nd card is set aside face down and nobody plays it; the hand summary shows what it was. So one card you can't see is in nobody's hand.</p>
        <p><strong>Bidding:</strong> starting left of the dealer, each player bids how many of the 17 tricks they will take, from 1 to 17, or <em>nil</em> (none). The bids don't have to add up to 17. When they add up to more, someone will be set.</p>
        <p><strong>Play:</strong> the player left of the dealer leads. Follow the led suit if you can; otherwise play anything. Spades are trumps: the highest spade wins, else the highest card of the suit led. The winner leads the next trick.</p>
        <p><strong>Breaking spades:</strong> you can't lead a spade until one has been played on another suit, unless you hold nothing but spades.</p>
        <p><strong>Scoring:</strong> make your bid and score 10 per trick bid, plus 1 per extra trick (a <em>bag</em>). Fall short and lose 10 per trick bid.</p>
        <p><strong>Bags:</strong> every time you collect 10 bags you lose 100 points.</p>
        <p><strong>Nil:</strong> take no tricks at all for +100; take even one and lose 100. Every trick a nil bidder takes is also a bag. Nobody can cover for you, and both other players want you to fail.</p>
        <p><strong>Blind nil</strong> (a house rule, off by default): before looking at your cards, bid nil for +200, or −200 if you take a trick. You can allow it always, or only for a player 100 or more behind the leader. With 17 unseen cards and no partner it rarely works; it's a comeback gamble.</p>
        <p><strong>Winning:</strong> when anyone reaches 300 (or the target you pick), the highest score wins. If two players are tied for the lead, play goes on.</p>
        <p><strong>Tips:</strong> with only two opponents to beat, kings and queens take tricks more often than in four-player Spades. Watch the scoreboard: helping one opponent set the other is often worth a bag. Tap a dimmed card to see why it can't be played.</p>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ solo

function SoloGame({ settings, resume, daily, onExit }: { settings: SoloSettings; resume: boolean; daily?: string; onExit: () => void }) {
  const model = useLocalGame(settings, resume, onExit, daily);
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [tipsReset, setTipsReset] = useState(false);
  const r = model.view.rules;
  const rulesText = [
    `game to ${r.targetScore}`,
    r.nil ? "nil allowed" : "no nil",
    !r.nil || r.blindNil === "off" ? "no blind nil" : r.blindNil === "always" ? "blind nil on any hand" : "blind nil when 100+ behind"
  ].join(" · ");
  const closeMenu = () => {
    setMenu(false);
    setConfirmRestart(false);
    setTipsReset(false);
  };
  return (
    <>
      {model.daily && <div className="daily-badge">Daily deal · {dailyLabel(model.daily)}</div>}
      <Table
        model={model}
        onMenu={() => {
          setTipsReset(false);
          setMenu(true);
        }}
      />
      {menu && (
        <Dialog title="Menu" onClose={closeMenu}>
          <p className="muted">
            Rules: {rulesText}{settings.pace < 1 ? " · fast bots" : ""}. Your game is saved in this browser.
          </p>
          {model.setDifficulty && <DifficultyPicker value={model.difficulty} onChange={model.setDifficulty} label="Bot level for this game" />}
          <VolumeControl />
          <div className="dialog-actions column">
            <button className="secondary-btn" onClick={closeMenu}>Keep playing</button>
            <button className="secondary-btn" onClick={() => { setRules(true); setMenu(false); }}>How to play</button>
            <button className="secondary-btn" disabled={tipsReset} onClick={() => { resetTips(); setTipsReset(true); }}>
              {tipsReset ? "Tips will show again" : "Show the beginner tips again"}
            </button>
            {confirmRestart ? (
              <button
                className="secondary-btn danger"
                onClick={() => {
                  model.newGame();
                  closeMenu();
                }}
              >
                Yes, throw this game away and restart
              </button>
            ) : (
              <button className="secondary-btn" onClick={() => setConfirmRestart(true)}>
                Restart (same rules)
              </button>
            )}
            <button className="primary-btn" onClick={onExit}>Main menu</button>
          </div>
        </Dialog>
      )}
      {rules && <RulesDialog onClose={() => setRules(false)} />}
    </>
  );
}

function VolumeControl() {
  const [vol, setVol] = useState(() => (isMuted() ? 0 : getVolume()));
  // Follow changes made elsewhere (the top-bar speaker button).
  useEffect(() => onSoundChange(() => setVol(isMuted() ? 0 : getVolume())), []);
  return (
    <div className="field menu-section">
      <span>Sound volume</span>
      <div className="volume-row">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(vol * 100)}
          aria-label="Sound volume"
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            setVol(v);
            setVolume(v);
            if (v === 0) setMuted(true);
          }}
          onPointerUp={() => sfx.preview()}
          onKeyUp={() => sfx.preview()}
        />
        <output>{vol === 0 ? "Off" : `${Math.round(vol * 100)}%`}</output>
      </div>
    </div>
  );
}
