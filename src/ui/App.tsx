
import { useMemo, useState } from 'react';
import { cards, cardsByKey } from '../data/catalog';
import { recommendWithExamples } from '../engine/recommend';
import { loadDataset } from '../learning/dataset';
import type { ReplayExample } from '../learning/types';
import ReplayLab from './ReplayLab';
import VisionModelLab from './VisionModelLab';
import MatchStatePanel from './MatchStatePanel';
import type { Card, MatchState } from '../engine/types';

const DEFAULT_DECK = ['knight', 'archers', 'fireball', 'giant', 'cannon', 'minions', 'musketeer', 'zap'];

function cardLabel(card: Card): string {
  const kind = card.role === 'unclassified' ? card.type : card.role;
  return `${card.elixir} iksir · ${kind}${card.special ? ' · özel' : ''}`;
}

export default function App() {
  const [ownElixir, setOwnElixir] = useState(5);
  const [opponentElixir, setOpponentElixir] = useState(4);
  const [pressure, setPressure] = useState<MatchState['pressure']>('medium');
  const [phase, setPhase] = useState<MatchState['phase']>('single');

  const [deck, setDeck] = useState<string[]>(DEFAULT_DECK);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'strategy' | 'replay' | 'state' | 'vision'>('strategy');
  const [trainingExamples, setTrainingExamples] = useState<ReplayExample[]>(() => loadDataset().examples);

  const [hand, setHand] = useState([
    'knight',
    'archers',
    'fireball',
    'giant'
  ]);

  const deckCards = useMemo(
    () => deck.map(id => cardsByKey.get(id)).filter((c): c is Card => c !== undefined),
    [deck]
  );

  const state: MatchState = useMemo(() => ({
    mode: '1v1',
    ownElixir,
    opponentElixir,
    ownTowerHp: 3000,
    opponentTowerHp: 3000,
    ownHand: hand.map(id => deckCards.find(c => c.key === id)).filter((c): c is Card => c !== undefined),
    opponentKnownCards: [],
    ownDeck: deckCards,
    phase,
    pressure
  }), [ownElixir, opponentElixir, pressure, phase, hand, deckCards]);

  const suggestions = useMemo(() => recommendWithExamples(state, trainingExamples), [state, trainingExamples]);

  const visibleCards = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    if (!q) return cards;
    return cards.filter(c =>
      c.name.toLocaleLowerCase('tr').includes(q) || c.nameEn.toLowerCase().includes(q)
    );
  }, [query]);

  function toggleDeckCard(id: string) {
    if (deck.includes(id)) {
      setDeck(deck.filter(x => x !== id));
      setHand(hand.filter(x => x !== id));
    } else if (deck.length < 8) {
      setDeck([...deck, id]);
    }
  }

  function toggleHandCard(id: string) {
    setHand(current => {
      if (current.includes(id)) {
        return current.filter(x => x !== id);
      }

      if (current.length >= 4) return current;

      return [...current, id];
    });
  }

  return (
    <main className="shell">
      <header>
        <div>
          <div className="eyebrow">WINDOWS DESKTOP · PROTOTYPE 0.2.0</div>
          <h1>Clash Royale <span>AI</span></h1>
          <p className="subtitle">1v1 strateji analiz laboratuvarı</p>
        </div>
        <div className="status"><i /> STRATEJİ MOTORU ÇALIŞIYOR</div>
      </header>

      <section className="notice">
        <strong>Geliştirme prototipi</strong>
        <span>Uygulama canlı oyuna bağlanmaz. Etiketli maç örnekleri varsa öğrenilmiş kararlar kullanılır; yoksa başlangıç strateji kuralları devrededir.</span>
      </section>

      <nav className="app-tabs" aria-label="Uygulama bölümleri">
        <button className={activeTab === 'strategy' ? 'active' : ''} onClick={() => setActiveTab('strategy')}>Strateji laboratuvarı</button>
        <button className={activeTab === 'replay' ? 'active' : ''} onClick={() => setActiveTab('replay')}>Maç analizi ve öğrenme</button>
        <button className={activeTab === 'state' ? 'active' : ''} onClick={() => setActiveTab('state')}>Maç durumu</button>
        <button className={activeTab === 'vision' ? 'active' : ''} onClick={() => setActiveTab('vision')}>Model testi</button>
      </nav>

      {activeTab === 'vision' ? <VisionModelLab /> : activeTab === 'state' ? <MatchStatePanel /> : activeTab === 'strategy' ? <div className="layout">
        <section className="panel">
          <h2>Maç durumunu gir</h2>

          <label>Kendi iksirin <b>{ownElixir}</b></label>
          <input type="range" min="0" max="10" value={ownElixir}
            onChange={e => setOwnElixir(Number(e.target.value))} />

          <label>Rakip tahmini iksiri <b>{opponentElixir}</b></label>
          <input type="range" min="0" max="10" value={opponentElixir}
            onChange={e => setOpponentElixir(Number(e.target.value))} />

          <label>Maç aşaması</label>
          <select value={phase}
            onChange={e => setPhase(e.target.value as MatchState['phase'])}>
            <option value="single">Normal iksir</option>
            <option value="double">Çift iksir</option>
            <option value="triple">Üçlü iksir</option>
            <option value="overtime">Uzatma</option>
          </select>

          <label>Rakip baskısı</label>
          <select value={pressure}
            onChange={e => setPressure(e.target.value as MatchState['pressure'])}>
            <option value="low">Düşük</option>
            <option value="medium">Orta</option>
            <option value="high">Yüksek</option>
          </select>

          <div className="section-title">
            <h3>Deste oluştur</h3>
            <span className="pill">{deck.length}/8</span>
          </div>

          <input type="search" className="search" placeholder="Kart ara..."
            value={query} onChange={e => setQuery(e.target.value)} />

          <div className="card-grid scroll">
            {visibleCards.map(card => (
              <button key={card.key}
                className={deck.includes(card.key) ? 'card selected' : 'card'}
                onClick={() => toggleDeckCard(card.key)}>
                <b>{card.name}</b>
                <small>{cardLabel(card)}</small>
              </button>
            ))}
          </div>

          <p className="hint">
            Destene en fazla 8 kart ekleyebilirsin.
          </p>

          <div className="section-title">
            <h3>Elindeki 4 kart</h3>
            <span className="pill">{hand.length}/4</span>
          </div>

          <div className="card-grid">
            {deckCards.map(card => (
              <button key={card.key}
                className={hand.includes(card.key) ? 'card selected' : 'card'}
                onClick={() => toggleHandCard(card.key)}>
                <b>{card.name}</b>
                <small>{cardLabel(card)}</small>
              </button>
            ))}
          </div>

          <p className="hint">
            Hamle önerileri yalnızca seçtiğin eldeki kartları kullanır.
          </p>
        </section>

        <section className="panel recommendations">
          <div className="section-title">
            <div>
              <h2>Hamle değerlendirmesi</h2>
              <p>Mevcut duruma göre öneriler</p>
            </div>
            <span className="pill">1v1</span>
          </div>

          {suggestions.map((item, index) => (
            <article className="suggestion" key={item.title}>
              <div className="suggestion-top">
                <span className="rank">0{index + 1}</span>
                <h3>{item.title}</h3>
                <span className="confidence">
                  %{Math.round(item.confidence * 100)}
                </span>
              </div>

              <ul>
                {item.reasoning.map(reason => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>

              {item.warning && (
                <p className="warning">{item.warning}</p>
              )}
            </article>
          ))}

          <div className="next">
            <strong>Deste bilgileri</strong>
            <p>Destendeki kart sayısı: {deck.length}/8</p>
            <p>Ortalama iksir: {deck.length
              ? (deckCards.reduce((sum, card) => sum + card.elixir, 0) / deck.length).toFixed(2)
              : '0.00'}</p>
            <p>Seçili el kartı: {hand.length}/4</p>
          </div>
        </section>
      </div> : <ReplayLab onExamplesChange={setTrainingExamples} />}

      <footer>
        Clash Royale AI · Bağımsız strateji analiz aracı · Hesap otomasyonu içermez
      </footer>
    </main>
  );
}
