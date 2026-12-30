import { forwardRef } from 'react';
import { recapFontFace, RECAP_FONT_FAMILY, RECAP_HEIGHT, RECAP_WIDTH } from '@/lib/recap-image';
import { formatDuration, type RecapData, type RecapPrivacy } from '@/lib/recap';
import { getRecapCharacter, characterMoney, recapCents, recordedDuration, visibleTableRebuys, type CharacterDirection } from '@/lib/recap-characters';
import RecapCharacterArt, { CHARACTER_HEART, CHARACTER_SPADE, RECAP_PAPER } from './RecapCharacterArt';
import { LOGO_ART } from '@/lib/logo-art';
import { SPADE_PATH } from '@/lib/spade';

interface Props {
  data: RecapData;
  privacy: RecapPrivacy;
  featuredPlayerId?: string;
  direction: CharacterDirection;
  decorative?: boolean;
  sharePreview?: boolean;
}

const { paper, ink, muted, rule } = RECAP_PAPER;

function positiveCount(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

const CharacterStoryCard = forwardRef<SVGSVGElement, Props>(function CharacterStoryCard(
  { data, privacy, featuredPlayerId, direction, decorative = false, sharePreview = false }, ref,
) {
  const persona = getRecapCharacter(data, privacy, featuredPlayerId);
  const duration = recordedDuration(data.durationMinutes);
  const rebuys = visibleTableRebuys(data, privacy);
  const tableCents = recapCents(data.totalBuyIn);
  const noHiddenPlayers = privacy.hiddenPlayerIds.length === 0;
  const result = persona.result === undefined ? undefined : characterMoney(persona.result, true);
  const stats: { label: string; value: string }[] = [];
  if (!persona.lineStats?.includes('players') && privacy.showPlayerCount !== false && positiveCount(data.playerCount)) {
    stats.push({ label: 'PLAYERS', value: String(data.playerCount) });
  }
  if (!persona.lineStats?.includes('duration') && privacy.showDuration !== false && duration) {
    stats.push({ label: 'DURATION', value: formatDuration(duration) });
  }
  if (privacy.showDollarAmounts && privacy.showLosses && noHiddenPlayers && tableCents !== undefined && tableCents > 0) {
    stats.push({ label: 'TABLE BUY-IN', value: characterMoney(data.totalBuyIn) });
  }
  if (!persona.lineStats?.includes('rebuys') && rebuys !== undefined) {
    stats.push({ label: 'TABLE REBUYS', value: String(rebuys) });
  }

  const title = persona.title.join(' ');
  const description = [
    title, persona.line.replace(/\.$/, ''),
    result && `My net result ${result}`,
    ...stats.map(({ label, value }) => `${label.toLowerCase()} ${value}`),
  ].filter(Boolean).join('. ');
  const singleStat = result === undefined && stats.length === 1;
  const noStats = result === undefined && stats.length === 0;
  const scale = noStats ? 1.5 : singleStat ? 1.42 : 1.215;
  const artY = result ? 550 : noStats ? 660 : singleStat ? 580 : 617;
  const statStart = result ? 1486 : singleStat ? 1470 : 1400;

  return <svg ref={ref} xmlns="http://www.w3.org/2000/svg" width={RECAP_WIDTH} height={RECAP_HEIGHT} viewBox={`0 0 ${RECAP_WIDTH} ${RECAP_HEIGHT}`}
    role={decorative ? undefined : 'img'} aria-hidden={decorative || undefined} aria-label={decorative ? undefined : sharePreview ? description : `Mainpot poker night: ${title}`}
    fontFamily={`"${RECAP_FONT_FAMILY}", Arial, sans-serif`} className="h-auto w-full rounded-[20px]">
    <defs><style data-recap-font>{recapFontFace()}</style></defs>
    <rect width={RECAP_WIDTH} height={RECAP_HEIGHT} fill={paper}/>
    <rect x="34" y="34" width="1012" height="1852" rx="47" fill="none" stroke={rule} strokeWidth="2"/>
    <RecapLogo ink={ink}/>
    <path d="M78 159H1002" stroke={rule} strokeWidth="2"/>
    <text textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontWeight="700" fontSize="108" letterSpacing="-4" fill={ink}>
      {persona.title.map((line, index) => <tspan key={line} x="540" y={338 + index * 111}>{line}{index === 0 ? ' ' : ''}</tspan>)}
    </text>
    {persona.line && <text x="540" y="531" textAnchor="middle" fontSize="40" fill={muted}>{persona.line}</text>}
    <g transform={`translate(${540 - 400 * scale} ${artY}) scale(${scale})`} aria-hidden="true">
      <RecapCharacterArt kind={persona.kind} direction={direction}/>
    </g>
    {result && <g transform="translate(80 1270)">
      <rect width="920" height="174" rx="15" fill={ink}/>
      <text x="40" y="57" fontSize="42" fontWeight="600" letterSpacing=".4" fill={paper}>MY NET RESULT</text>
      <text x="40" y="138" fontSize={Math.min(74, Math.floor(1260 / result.length))} fontWeight="700" fill={paper}>{result}</text>
      <path d={persona.kind === 'sponsor' ? CHARACTER_HEART : CHARACTER_SPADE} transform="translate(814 49) scale(3.1)" fill={paper} opacity=".75"/>
    </g>}
    {stats.map(({ label, value }, index) => <g key={label} transform={`translate(${80 + (index % 2) * 476} ${statStart + Math.floor(index / 2) * 123})`}>
      <path d={stats.length === 1 ? "M0 0h920" : "M0 0h444"} stroke={rule} strokeWidth="2"/>
      <text y="45" fontSize="42" fontWeight="600" letterSpacing=".4" fill={muted}>{label}</text>
      <text y="101" fontSize={Math.min(48, Math.floor(690 / value.length))} fontWeight="600" fill={ink}>{value}</text>
    </g>)}
    <g transform="translate(78 1760)">
      <path d="M0 0h924" stroke={rule} strokeWidth="2"/>
      <text x="924" y="69" textAnchor="end" fontSize="46" fontWeight="600" fill={ink}>mainpot.app</text>
    </g>
  </svg>;
});
export default CharacterStoryCard;

function RecapLogo({ ink }: { ink: string }) {
  const { width, top, height, spade, chip, letters } = LOGO_ART;
  return <svg data-logo x="78" y="61" width="310" height={310 * height / width} viewBox={`0 ${top} ${width} ${height}`} aria-hidden="true">
    <title>Mainpot</title>
    <path d={letters} fill={ink}/>
    <path d={SPADE_PATH} fill="#5a2a6b" transform={`translate(${spade.x} ${spade.y}) scale(1.5)`}/>
    <g fill="none" transform={`translate(${chip.x} ${chip.y}) scale(${57.5 / 48})`}>
      <circle cx="24" cy="24" r="16.5" stroke="#5a2a6b" strokeWidth="15"/>
      <circle cx="24" cy="24" r="18.5" stroke="#d9b8e8" strokeWidth="6.5" strokeDasharray="9.7 9.67" transform="rotate(-105 24 24)"/>
    </g>
  </svg>;
}
