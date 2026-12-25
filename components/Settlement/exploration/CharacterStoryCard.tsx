import { forwardRef } from 'react';
import { recapFontFace, RECAP_FONT_FAMILY, RECAP_HEIGHT, RECAP_WIDTH } from '@/lib/recap-image';
import { formatDuration, type RecapData, type RecapPrivacy } from '@/lib/recap';
import { getRecapCharacter, characterMoney, recapCents, recordedDuration, visibleTableRebuys, type CharacterDirection } from '@/lib/recap-characters';
import RecapCharacterArt, { CHARACTER_HEART, CHARACTER_SPADE, RECAP_PAPER } from './RecapCharacterArt';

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
    {/* Keep the public wordmark paths inline so the preview and raster export share one SVG. */}
    <svg x="78" y="61" width="310" height="89" viewBox="0 0 432 123.55" fill={ink} aria-hidden="true">
      <title>Mainpot</title>
      <g fillRule="evenodd" transform="translate(1 6)">
        <path transform="translate(0 0)" d="M1 87V80Q8 80 8 73V29Q8 22 1 22V15H27L47 59L66 15H91V22Q84 22 84 29V73Q84 80 91 80V87H60V80Q67 79 67 73V40L47 84H39L19 40V73Q19 80 27 80V87Z"/>
        <path transform="translate(0 0)" d="M133 40Q137 35 146 34H149V73Q149 80 155 79V86Q151 89 144 89Q135 89 133 81Q127 89 117 89C102 89 94 78 94 63C94 46 104 34 118 34Q128 34 133 40ZM131.6 61C131.6 49 128 44 122 44C115 44 112 51 112 62C112 73 115 79 121 79C128 79 131.6 72 131.6 61Z"/>
        <path transform="translate(2 0)" d="M158 87V80Q165 80 165 73V52Q165 46 158 46V40L177 34H182V73Q182 80 189 80V87Z"/>
        <path transform="translate(2.5 0)" d="M194 87V80Q200 80 200 73V52Q200 46 194 46V40L212 34H216V43Q224 34 236 34Q253 34 253 54V73Q253 80 259 80V87H231V80Q236 80 236 73V56C236 49 234 45 228 45C221 45 217 51 217 60V73Q217 80 222 80V87Z"/>
        <path transform="translate(2.8 0)" d="M263 107V100Q270 100 270 93V52Q270 46 263 46V40L282 34H286V42Q293 34 303 34C316 34 325 44 325 60C325 78 314 89 299 89Q292 89 287 85V93Q287 100 295 100V107ZM287 64C287 75 290 80 296 80C303 80 307 73 307 61C307 50 304 44 298 44C291 44 287 51 287 64Z"/>
        <path transform="translate(3 0)" d="M357 34C375 34 385 45 385 61C385 78 373 89 356 89C339 89 329 78 329 62C329 45 340 34 357 34ZM356 43C349 43 347 50 347 60C347 71 350 80 357 80C364 80 367 73 367 63C367 52 364 43 356 43Z"/>
        <path transform="translate(4 0)" d="M393 46H387V38Q399 35 403 18H410V35H424V45H410V69Q410 82 423 76L425 83Q420 89 409 89Q393 89 393 72Z"/>
        <path fill="#d44316" transform="translate(175.5 -2) scale(1.05)" d="M0 0C-3.3 5.6-13.4 9-13.4 16.3C-13.4 21.5-7.3 24.4-2.5 20.4Q-2.9 24.4-7.1 28H7.1Q2.9 24.4 2.5 20.4C7.3 24.4 13.4 21.5 13.4 16.3C13.4 9 3.3 5.6 0 0Z"/>
      </g>
    </svg>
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
