import { useEffect, useState, type ReactNode } from "react";
import { cardLabel } from "../engine/cards";
import { BAG_LIMIT, BAG_PENALTY, HAND_SIZE, standings, type CompletedTrick, type HandResult, type Seat } from "../engine/game";
import type { PlayerView } from "../engine/view";
import { PlayingCard, SuitIcon } from "./Card";
import { ScoreChart } from "./ScoreChart";
import { GameOverRecord } from "./stats";
import { POSITION_NAMES, relativePosition, seatName, type SeatDisplay, type TableModel } from "./model";

export function Dialog({ title, onClose, children, wide, className = "" }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean; className?: string }) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className={`dialog ${wide ? "is-wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** You first, then the player on your left, then the one on your right. */
/** Matches the player board: you in gold, the left seat pink, the right seat teal. */
const SEAT_LINE_COLORS = ["var(--gold)", "#f2a7bb", "#9be0cd"];
const tableOrder = (you: Seat): Seat[] => [0, 1, 2].map((k) => ((you + k) % 3) as Seat);

export function ScoreSheet({ view, seats, onClose }: { view: PlayerView; seats: SeatDisplay[]; onClose: () => void }) {
  const order = tableOrder(view.seat);
  return (
    <Dialog title="Scoreboard" onClose={onClose} wide>
      <p className="dialog-sub">
        First to {view.rules.targetScore} wins; the highest score takes it. Every {BAG_LIMIT} bags cost {BAG_PENALTY}.
      </p>
      <ScoreChart
        target={view.rules.targetScore}
        series={order.map((s, k) => ({ label: seatName(seats, s, view.seat), totals: view.history.map((h) => h.totals[s]), you: s === view.seat, color: SEAT_LINE_COLORS[k] }))}
      />
      <div className="score-scroll">
        <table className="score-table">
          <thead>
            <tr>
              <th>Hand</th>
              {order.map((s) => (
                <th key={s} className={s === view.seat ? "is-you" : ""}>{seatName(seats, s, view.seat)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.history.map((h) => (
              <tr key={h.handNumber}>
                <td className="hand-cell">{h.handNumber + 1}</td>
                {order.map((s) => {
                  const r = h.players[s];
                  return (
                    <td key={s}>
                      <span className="score-bid">
                        {r.nil ? (r.blind ? "blind nil" : "nil") : `bid ${r.bid}`} · took {r.won}
                        {!r.made && <span className="set-tag">{r.nil ? "broken" : "set"}</span>}
                        {r.bagPenalty < 0 && <span className="set-tag">bags {r.bagPenalty}</span>}
                      </span>
                      <span className={`score-delta ${r.points < 0 ? "pts-bad" : ""}`}>{fmt(r.points)}</span>
                      <span className="score-total">{h.totals[s]}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
            {view.history.length === 0 && (
              <tr>
                <td colSpan={4} className="muted center">No hands finished yet.</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              {order.map((s) => (
                <td key={s}>
                  <strong>{view.scores[s]}</strong> <span className="muted">· {view.bags[s]} bags</span>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Dialog>
  );
}

function MiniTrick({ trick, seats, you }: { trick: CompletedTrick; seats: SeatDisplay[]; you: Seat }) {
  return (
    <div className="mini-trick">
      {trick.plays.map((p) => (
        <div key={p.card} className={`mini-play ${p.seat === trick.winner ? "is-winner" : ""}`}>
          <PlayingCard card={p.card} className="mini-card" />
          <span>{p.seat === you ? "You" : seats[p.seat].name}</span>
        </div>
      ))}
    </div>
  );
}

export function TrickLog({ view, seats, onClose }: { view: PlayerView; seats: SeatDisplay[]; onClose: () => void }) {
  return (
    <Dialog title={`Tricks this hand (${view.tricks.length}/${HAND_SIZE})`} onClose={onClose} wide>
      {view.tricks.length === 0 && <p className="muted">No tricks yet.</p>}
      <ol className="trick-log">
        {[...view.tricks].reverse().map((t, i) => (
          <li key={view.tricks.length - i}>
            <div className="trick-log-head">
              <span>Trick {view.tricks.length - i}</span>
              <span>{t.winner === view.seat ? "You" : seats[t.winner].name} took it</span>
            </div>
            <MiniTrick trick={t} seats={seats} you={view.seat} />
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

export function LastTrickDialog({ trick, seats, you, onClose, onAll }: { trick: CompletedTrick; seats: SeatDisplay[]; you: Seat; onClose: () => void; onAll?: () => void }) {
  return (
    <Dialog title="Last trick" onClose={onClose}>
      <div className="last-trick-grid">
        {trick.plays.map((p) => (
          <div key={p.card} className={`last-slot slot-${POSITION_NAMES[relativePosition(p.seat, you)]} ${p.seat === trick.winner ? "is-winner" : ""}`}>
            <PlayingCard card={p.card} className="last-card" />
            <span>{p.seat === you ? "You" : seats[p.seat].name}{p.seat === trick.leader ? " · led" : ""}</span>
          </div>
        ))}
      </div>
      <p className="last-trick-caption">
        {trick.winner === you ? "You" : seats[trick.winner].name} took the trick
      </p>
      {onAll && (
        <p className="center">
          <button className="link-btn" onClick={onAll}>Every trick this hand</button>
        </p>
      )}
    </Dialog>
  );
}

/** One player's hand, line by line, the way it was scored. */
function PlayerBreakdown({ h, seat, seats, you }: { h: HandResult; seat: Seat; seats: SeatDisplay[]; you: Seat }) {
  const r = h.players[seat];
  const rows: [string, number, string?][] = [];
  if (r.nil) {
    rows.push([`${r.blind ? "Blind nil" : "Nil"} ${r.made ? "made" : `broken (${r.won} trick${r.won === 1 ? "" : "s"})`}`, r.bidPoints, r.made ? "pts-good" : "pts-bad"]);
  } else {
    const extra = r.made && r.won > r.bid ? ` (+${r.won - r.bid} over)` : "";
    rows.push([`Bid ${r.bid}, took ${r.won}${extra}: ${r.made ? "made" : "set"}`, r.bidPoints, r.made ? "pts-good" : "pts-bad"]);
  }
  if (r.bags) rows.push([`${r.bags} bag${r.bags === 1 ? "" : "s"}`, r.bags]);
  if (r.bagPenalty) rows.push([`Reached ${BAG_LIMIT} bags`, r.bagPenalty, "pts-bad"]);
  return (
    <section className={`breakdown ${seat === you ? "is-us" : ""}`}>
      <h3>{seatName(seats, seat, you)}</h3>
      <table className="summary-table">
        <tbody>
          {rows.map(([label, pts, cls], i) => (
            <tr key={i}>
              <td>{label}</td>
              <td className={cls ?? ""}>{fmt(pts)}</td>
            </tr>
          ))}
          <tr className="breakdown-total">
            <td>This hand</td>
            <td className={r.points < 0 ? "pts-bad" : ""}>{fmt(r.points)}</td>
          </tr>
          <tr>
            <td>Score · bags</td>
            <td>
              <strong>{h.totals[seat]}</strong> <span className="muted">· {h.bagTotals[seat]}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function Breakdowns({ h, seats, you }: { h: HandResult; seats: SeatDisplay[]; you: Seat }) {
  return (
    <>
      <div className="breakdowns three">
        {tableOrder(you).map((s) => (
          <PlayerBreakdown key={s} h={h} seat={s} seats={seats} you={you} />
        ))}
      </div>
      <div className="out-card-line">
        <PlayingCard card={h.outCard} className="mini-card" />
        <span>Out of play this hand: the {cardLabel(h.outCard)}. Nobody held it.</span>
      </div>
    </>
  );
}

export function HandSummaryDialog({ model }: { model: TableModel }) {
  const { view, seats } = model;
  const h = view.history[view.history.length - 1];
  if (!h) return null;
  const you = view.seat;
  const top = Math.max(...view.scores);
  const tiedPast = top >= view.rules.targetScore && view.scores.filter((s) => s === top).length > 1;
  return (
    <Dialog title={`Hand ${h.handNumber + 1} done`} wide>
      <Breakdowns h={h} seats={seats} you={you} />
      <p className="dialog-sub center">
        Game to {view.rules.targetScore}. {tiedPast ? "Tied for the lead past the target: one more hand. " : ""}
        Next to deal: {seatName(seats, (h.dealer + 1) % 3, you)}.
      </p>
      <button className="primary-btn wide" onClick={model.ready} autoFocus>
        Deal next hand
      </button>
    </Dialog>
  );
}

const CONFETTI = Array.from({ length: 36 }, (_, i) => ({
  suit: (i % 4) as 0 | 1 | 2 | 3,
  x: (i * 37) % 100,
  delay: ((i * 53) % 90) / 100,
  dur: 2.2 + ((i * 29) % 12) / 10,
  spin: ((i * 71) % 2 ? 1 : -1) * (180 + ((i * 17) % 360)),
  size: 12 + ((i * 13) % 14)
}));

/** Falling suit symbols behind the win dialog. */
function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {CONFETTI.map((c, i) => (
        <span
          key={i}
          className={c.suit === 1 || c.suit === 2 ? "is-red" : ""}
          style={{ left: `${c.x}%`, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, "--spin": `${c.spin}deg` } as React.CSSProperties}
        >
          <SuitIcon suit={c.suit} size={c.size} />
        </span>
      ))}
    </div>
  );
}

export function GameOverDialog({ model }: { model: TableModel }) {
  const { view, seats } = model;
  const you = view.seat;
  const won = view.winner === you;
  const places = standings(view.scores);
  const nils = view.history.flatMap((h) => h.players.filter((p) => p.nil));
  const last = view.history[view.history.length - 1];
  const [sheet, setSheet] = useState(false);
  // The full scoreboard replaces this dialog rather than stacking on top of it; closing it comes back here.
  if (sheet) return <ScoreSheet view={view} seats={seats} onClose={() => setSheet(false)} />;
  const place = places.indexOf(you);
  return (
    <Dialog title={won ? "You win!" : "Game over"} className="gameover-dialog" wide>
      {won && <Confetti />}
      <p className="center big">
        {won ? "You win the cutthroat game." : `${seats[view.winner ?? places[0]].name} wins. You finish ${place === 1 ? "second" : "third"}.`}
      </p>
      <ol className="podium">
        {places.map((s, i) => (
          <li key={s} className={`${i === 0 ? "is-winner" : ""} ${s === you ? "is-you" : ""}`}>
            <span className="podium-rank">{i + 1}</span>
            <span className="podium-name">{seatName(seats, s, you)}</span>
            <strong>{view.scores[s]}</strong>
          </li>
        ))}
      </ol>
      <GameOverRecord id={model.recordId ?? null} />
      {last && (
        <details className="final-hand" open>
          <summary>Last hand ({last.handNumber + 1}) scored</summary>
          <Breakdowns h={last} seats={seats} you={you} />
        </details>
      )}
      <p className="dialog-sub center">
        {view.history.length} hand{view.history.length === 1 ? "" : "s"} · {nils.filter((n) => n.made).length}/{nils.length} nils made ·{" "}
        <button className="link-btn" onClick={() => setSheet(true)}>Full scoreboard</button>
      </p>
      <div className="dialog-actions">
        <button className="primary-btn" onClick={model.newGame}>Play again</button>
        <button className="secondary-btn" onClick={model.leave}>Main menu</button>
      </div>
    </Dialog>
  );
}
