'use client';

import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { importPokemonChecklistAction, searchPokemonSetsAction, trackSetAction } from '@/app/actions/collection/sets';
import type { PokemonSetLite, SetCategory } from '@/lib/collection/sets';

/** "Track a set" form. Pokémon sets can be picked from the official list (auto-imports the checklist). */
export default function TrackSetForm({ onTracked, initial }: { onTracked: (id: string, note?: string) => void; initial?: { year: string; setName: string; category: SetCategory } }) {
  const [category, setCategory] = useState<SetCategory>(initial?.category ?? 'basketball');
  const [year, setYear] = useState(initial?.year ?? '');
  const [setName, setSetName] = useState(initial?.setName ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pq, setPq] = useState('');
  const [pResults, setPResults] = useState<PokemonSetLite[] | null>(null);

  const token = async () => (await getCurrentUserIdToken()) ?? '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('track'); setError(null);
    try {
      const res = await trackSetAction(await token(), { year, setName, category });
      if (!res.success) { setError(res.error); return; }
      onTracked(res.id);
    } finally { setBusy(null); }
  };

  const searchPokemon = async () => {
    if (!pq.trim()) return;
    setBusy('psearch'); setError(null);
    try {
      const res = await searchPokemonSetsAction(await token(), pq);
      if (!res.success) { setError(res.error); return; }
      setPResults(res.sets);
    } finally { setBusy(null); }
  };

  const pickPokemon = async (s: PokemonSetLite) => {
    setBusy(`p:${s.id}`); setError(null);
    try {
      const t = await token();
      const res = await trackSetAction(t, { year: '', setName: s.name, category: 'pokemon' });
      if (!res.success) { setError(res.error); return; }
      const imp = await importPokemonChecklistAction(t, res.id, s.id);
      onTracked(res.id, imp.success ? `Loaded the official ${imp.saved}-card list.` : imp.error);
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-4" data-testid="track-set-form">
      <div className="space-y-1.5">
        <Label htmlFor="set-category">Type</Label>
        <Select value={category} onValueChange={(v) => setCategory(v as SetCategory)}>
          <SelectTrigger id="set-category" className="w-full sm:w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="basketball">Basketball cards</SelectItem>
            <SelectItem value="pokemon">Pokémon cards</SelectItem>
            <SelectItem value="other">Other cards</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {category === 'pokemon' && (
        <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
          <p className="text-xs text-muted-foreground">Find the set in the official Pokémon card list and we&apos;ll load every card in it.</p>
          <div className="flex gap-2">
            <Input value={pq} onChange={(e) => setPq(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchPokemon(); } }} placeholder="e.g. Evolving Skies" aria-label="Search Pokémon sets" data-testid="pokemon-set-search" />
            <Button type="button" variant="outline" onClick={searchPokemon} disabled={busy === 'psearch'}>
              {busy === 'psearch' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </Button>
          </div>
          {pResults && (pResults.length ? (
            <ul className="space-y-1">
              {pResults.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => pickPokemon(s)} disabled={!!busy} className="w-full text-left rounded-lg border border-border bg-card px-3 py-2 text-sm hover:bg-muted flex items-center justify-between gap-2">
                    <span><span className="font-semibold">{s.name}</span> <span className="text-muted-foreground">· {s.series} · {String(s.releaseDate).slice(0, 4)} · {s.total} cards</span></span>
                    {busy === `p:${s.id}` && <Loader2 className="h-4 w-4 animate-spin" />}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted-foreground">No sets found. Type it below instead.</p>)}
        </div>
      )}

      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="set-year">Year / season{category === 'pokemon' ? ' (optional)' : ''}</Label>
            <Input id="set-year" value={year} onChange={(e) => setYear(e.target.value)} placeholder="2023-24" data-testid="set-year" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-name">Set</Label>
            <Input id="set-name" value={setName} onChange={(e) => setSetName(e.target.value)} placeholder={category === 'pokemon' ? 'Evolving Skies' : 'Panini Prizm'} data-testid="set-name" />
          </div>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <Button type="submit" disabled={busy === 'track'} data-testid="track-set-submit">
          {busy === 'track' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : null}Track this set
        </Button>
      </form>
    </div>
  );
}
