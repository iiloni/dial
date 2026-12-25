import { archetypeSchema } from '@dial/shared';
import { ChoicePills } from '@/components/ChoicePills/ChoicePills';
import { ARCHETYPE_NAMES } from '@/lib/gearText';
import { useMode } from '@/lib/userSettings';
import {
  type BrewerDraft,
  brewerDraftOfKind,
  type NewBrewerDraft,
  otherBrewerDraft,
} from './brewerDraft';
import { COMMON_BREWERS } from './commonBrewers';

const OTHER = 'Other';

/**
 * The first step of a new brewer: what it is, under the way it brews. Custom comes last, and Guided
 * leaves it out (docs/spec.md, "Two modes").
 */
export function KindPicker({
  chosen,
  onPick,
}: {
  chosen: Pick<NewBrewerDraft, 'archetype' | 'kind'>;
  onPick: (picked: NewBrewerDraft) => void;
}) {
  const isGuided = useMode() === 'guided';
  const archetypes = archetypeSchema.options.filter((each) => !isGuided || each !== 'custom');
  return archetypes.map((archetype) => {
    const kinds = COMMON_BREWERS.filter((brewer) => brewer.archetype === archetype);
    return (
      <ChoicePills
        key={archetype}
        legend={ARCHETYPE_NAMES[archetype]}
        options={[...kinds.map(({ name }) => name), OTHER].map((name) => ({
          value: name,
          label: name === OTHER && kinds.length === 0 ? 'Anything else' : name,
        }))}
        chosen={chosen.archetype === archetype && chosen.kind ? [chosen.kind] : []}
        onToggle={(kind) => {
          const common = kinds.find(({ name }) => name === kind);
          const brewer: BrewerDraft = common ? brewerDraftOfKind(common) : otherBrewerDraft();
          onPick({ archetype, kind, brewer });
        }}
      />
    );
  });
}
