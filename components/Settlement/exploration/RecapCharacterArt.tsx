import { useId } from 'react';
import type { CharacterDirection, CharacterKind } from '@/lib/recap-characters';

export const RECAP_PAPER = {
  ink: '#172c42',
  paper: '#faf5e9',
  sheet: '#fffdf6',
  muted: '#4e5b62',
  rule: '#d4c9b8',
  suitRed: '#a53720',
  illustrationOrange: '#f57848',
  buff: '#ede4d5',
};
const { ink, sheet: paper, illustrationOrange: orange, buff, suitRed } = RECAP_PAPER;
export const CHARACTER_SPADE = 'M12 2C9.95 5.6 4 9.02 4 14.13A4.12 4.12 0 0 0 8.12 18.25c1.14 0 2.18-.47 2.94-1.23-.23 1.82-.97 3.23-2.31 4.98h6.5c-1.34-1.75-2.08-3.16-2.31-4.98a4.15 4.15 0 0 0 7.06-2.89C20 9.02 14.05 5.6 12 2Z';
export const CHARACTER_HEART = 'M12 21.25 10.48 19.87C5.08 15 1.5 11.77 1.5 7.8A5.3 5.3 0 0 1 6.85 2.5 5.8 5.8 0 0 1 12 5.48 5.8 5.8 0 0 1 17.15 2.5 5.3 5.3 0 0 1 22.5 7.8c0 3.97-3.58 7.2-8.98 12.08L12 21.25Z';
const card = 'M-145-151Q-147-182-112-183L111-186Q145-187 146-154C151-59 141 56 150 150Q153 181 121 185L-113 190Q-151 191-150 155C-147 52-139-50-145-151Z';

type Placement = [x: number, y: number, rotation: number];
const poses: Record<CharacterKind, {
  tilt: number; arms: string; legs: string; left: Placement; right: Placement;
}> = {
  mayor: { tilt: -8, arms: 'M-128-8Q-178 26-211-24M132 36Q183 104 211 57', legs: 'M328 454Q309 511 303 546M457 461Q482 507 485 546', left: [303,546,-2], right: [485,546,2] },
  sponsor: { tilt: 8, arms: 'M-132 19Q-207 64-231 13M128 83Q184 114 179 63', legs: 'M331 464Q315 516 290 546M456 464Q475 512 480 546', left: [290,546,0], right: [480,546,0] },
  baron: { tilt: 0, arms: 'M-131 13Q-184 55-217 4M131 13Q184 55 217 4', legs: 'M329 468Q333 514 350 546M470 468Q461 514 450 546', left: [350,546,0], right: [450,546,0] },
  social: { tilt: -13, arms: 'M-127-7Q-199 11-220-73M130 13Q198 58 189 106', legs: 'M329 451Q329 519 347 546M457 456Q495 513 534 544', left: [347,546,0], right: [534,544,-4] },
  encore: { tilt: 10, arms: 'M-135 0Q-206 46-229 8M127 10Q188 46 224-28', legs: 'M329 462Q310 507 252 503M460 465Q453 522 458 546', left: [252,503,14], right: [458,546,0] },
  marathoner: { tilt: 15, arms: 'M-129-22Q-197-51-189 18M129-27Q188 10 207-57', legs: 'M334 450Q270 484 240 515M450 463Q517 473 487 538', left: [240,515,-20], right: [487,538,-12] },
  correspondent: { tilt: -5, arms: 'M-131-3Q-189-20-207-111M128 62Q189 112 176 38', legs: 'M331 456Q324 510 319 546M466 463Q473 505 496 546', left: [319,546,0], right: [496,546,0] },
};

const expressions: Record<CharacterKind, string> = {
  mayor: 'M-28-27Q0 8 29-27m-63 3 8-6m49-1 10 7',
  sponsor: 'M-20-26Q-3-9 16-24',
  baron: 'M-20-19q20 5 40 0',
  social: 'M-17-22Q9-9 31-29m-6-3 7 5',
  encore: 'M-31-30Q-1-12 32-34Q22 4-7 1Q-23-4-31-30Z',
  marathoner: 'M-17-20q20-9 35-2',
  correspondent: 'M-19-22q10 8 24 3',
};

function Shoe({ at: [x,y,angle], left }: { at: Placement; left?: boolean }) {
  return <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${left ? -1 : 1} 1)`}>
    <path d="M-16-17Q-4-25 14-19L18-10Q47-19 55 7L54 15Q16 23-22 16L-22 1Z" fill={ink}/>
    <path d="M-15 10Q17 16 48 10M20-8l4 6m6-8 4 5" fill="none" stroke={paper} strokeWidth="3"/>
    <path d="M-16-12h8V3h-8Z" fill={orange}/>
  </g>;
}

/** Glove wraps the object with a rear palm, then overlapping fingers. */
function Grip({ at: [x,y,angle], children }: { at: Placement; children: React.ReactNode }) {
  return <g transform={`translate(${x} ${y}) rotate(${angle})`} fill={paper} stroke={ink} strokeWidth="5">
    <path d="M-16 4Q-26-9-20-27L-10-43Q2-53 13-39L29-21 17 1 9 9Z"/>
    <path d="M-17 1Q-3-2 12 6L9 17Q-7 17-20 11Z"/>
    {children}
    <path d="M-16-15Q-24-29-14-34Q-10-36-5-31L4-24Q11-17 5-13Q0-10-6-14L-10-17"/>
    <path d="M20-33Q34-35 33-24Q39-19 32-14Q33-5 22-5L13-8Q5-12 12-18Q4-25 12-30Z"/>
    <path d="M12-18l13 2m-13-9 12 1" fill="none" strokeWidth="3"/>
  </g>;
}

function Hand({ at: [x,y,angle], wave = false }: { at: Placement; wave?: boolean }) {
  return <g transform={`translate(${x} ${y}) rotate(${angle})`} fill={paper} stroke={ink} strokeWidth="5">
    {wave
      ? <path d="M-13 4Q-32-8-36-24Q-39-34-30-33L-18-22-23-48Q-25-60-16-61Q-8-62-6-52L-1-33 4-58Q8-68 16-64Q23-60 20-50L17-30Q28-46 36-39Q43-33 31-16Q23-1 12 5Z"/>
      : <path d="M-16 4Q-28-9-18-25Q-11-35 0-29Q11-37 21-28Q32-17 21-1L10 8Z"/>}
    <path d="M-10-13Q0-21 11-13" fill="none" strokeWidth="3"/>
    <path d="M-15 2Q-1 0 13 4L12 13Q-3 14-17 10Z"/>
  </g>;
}

function PropsAndHands({ kind }: { kind: CharacterKind }) {
  switch (kind) {
    case 'mayor': return <>
      <Grip at={[-211,-24,-33]}>
        <circle cx="5" cy="-62" r="42" fill={ink}/>
        <circle cx="9" cy="-67" r="41" fill={orange}/>
        <circle cx="9" cy="-67" r="33" fill="none" stroke={paper} strokeWidth="7" strokeDasharray="12 14"/>
        <circle cx="9" cy="-67" r="25" fill={paper} strokeWidth="3"/>
        <path d={CHARACTER_SPADE} transform="translate(-9 -85) scale(1.5)" fill={ink} stroke="none"/>
      </Grip>
      <Hand at={[211,57,55]}/>
    </>;
    case 'sponsor': return <>
      <g transform="translate(-231 13) rotate(-8)" stroke={ink} strokeWidth="5" fill={paper}>
        <path d="M-23 12-21 2Q-30-4-32-13Q-34-22-25-23H28Q35-23 35-16Q34-8 24-5L12-2 7 16Z"/>
        <path d="M-21 2 10 7" fill="none" strokeWidth="3"/>
        <path d="M-73-32H77L66-19Q0-13-62-19Z" fill={buff}/>
        {[0,1,2,3].map(i => <g key={i} transform={`translate(${i * -2} ${-39-i*12})`}>
          <path d="M-33 0Q-32-8 0-8Q32-8 33 0V6Q29 12 0 12Q-29 12-33 6Z" fill={i % 2 ? buff : orange} strokeWidth="3"/>
          <path d="M-21 1v6m21-6v6m21-7v6" stroke={paper} strokeWidth="3"/>
        </g>)}
      </g>
      <Hand at={[179,63,159]}/>
    </>;
    case 'baron': return <>
      <Hand at={[-217,4,-47]} wave/>
      <Hand at={[217,4,47]} wave/>
    </>;
    case 'social': return <>
      <Hand at={[-220,-73,-19]} wave/>
      <Hand at={[189,106,150]}/>
    </>;
    case 'encore': return <>
      <g transform="translate(-229 8) rotate(-72)" fill={paper} stroke={ink} strokeWidth="5">
        <path d="M-13 5Q-29-6-37-27Q-42-39-33-42Q-26-43-20-31L-10-22 2-36Q8-43 15-39Q22-35 16-27L10-21 29-29Q40-33 42-25Q45-17 35-13L17-5 12 7Z"/>
        <path d="M-6-13Q2-20 13-17" fill="none" strokeWidth="3"/>
        <path d="M-15 2 13 5 10 16-17 12Z"/>
      </g>
      <g transform="translate(224 -28) rotate(27)" fill={paper} stroke={ink} strokeWidth="5">
        <path d="M-17 3Q-27-17-18-36Q-9-51 7-45L23-29 18-5 9 8Z"/>
        <path d="M-19 0 13 5 9 17-20 11Z"/>
        <rect x="-12" y="-168" width="24" height="231" rx="5" fill={ink}/>
        <path d="M-12-163Q-12-169-6-169H5Q12-169 12-163V-132H-12Z" fill={orange}/>
        <path d="M-12 45H12V58Q12 63 6 63H-6Q-12 63-12 58Z" fill={buff}/>
        <path d="M11-36q16-4 19 7q12 5 4 16q-1 13-14 14L2-3q-9-2-7-10q-8-5-2-12q-4-8 4-11Z"/>
        <path d="M-5-12q11 4 24 4M-5-25q10 4 17 4" fill="none" strokeWidth="3.5"/>
        <path d="M-18-3Q-28-12-20-23Q-15-31-6-32Q2-33 5-27Q8-21 1-17L-8-12"/>
      </g>
    </>;
    case 'marathoner': return <>
      <Hand at={[-189,18,132]}/>
      <Grip at={[207,-57,-10]}>
        <path d="M3-112h16v19H3Z" fill={orange}/>
        <circle cx="11" cy="-62" r="35" fill={paper}/>
        <path d="M11-83v23l15 7" fill="none"/>
        <path d="M-13-46l6 4m39-35 5 5" strokeWidth="3"/>
      </Grip>
    </>;
    case 'correspondent': return <>
      <g transform="translate(-207 -111) rotate(-17)" fill={paper} stroke={ink} strokeWidth="5">
        <path d="M-17 4Q-24-8-22-25L-20-49Q-17-60-7-54L13-35 27-16 16 2 9 9Z"/>
        <path d="M-18 1 13 5 9 17-20 12Z"/>
        <rect x="-28" y="-133" width="80" height="115" rx="13" fill={ink}/>
        <rect x="-19" y="-122" width="62" height="77" rx="6" fill={buff} strokeWidth="2"/>
        <path d="M-6-102H29M-6-89H19" stroke={ink} strokeWidth="4"/>
        <path d="M1-32h22" stroke={buff} strokeWidth="3"/>
        <path d="M52-68Q64-67 62-56L58-32Q56-21 48-19L36-21Q28-23 30-29Q23-35 30-42L44-48 48-61Q48-67 52-68Z"/>
        <path d="M30-29 45-33M30-42l15-3" fill="none" strokeWidth="3.5"/>
        <path d="M-16-5Q-28-13-24-25L-22-44Q-19-55-10-53Q-2-50-4-42L-6-30Q6-38 10-32Q16-25 7-20L-2-15"/>
      </g>
      <Hand at={[176,38,-29]}/>
    </>;
  }
}

function Headwear({ kind, pocket }: { kind: CharacterKind; pocket: boolean }) {
  const y = pocket ? (kind === 'baron' ? 19 : 27) : 0;
  return <g transform={`translate(0 ${y})`} stroke={ink} strokeWidth="5">
    {kind === 'mayor' && <>
      <path d="M-114-179l12-80q81-15 178 0l23 78Z" fill={ink}/>
      <path d="M-109-204q105-15 197 1l7 24h-207Z" fill={orange}/>
      <path d="M-144-179q133-25 276-4" fill="none" strokeWidth="15"/>
    </>}
    {kind === 'baron' && <>
      <path d="M-86-174-104-228-52-209 0-249 52-209 104-228 86-174Z" fill={buff}/>
      <path d="M-84-187H84" fill="none"/>
      <path d="M0-229l10 13-10 13-10-13Z" fill={orange} strokeWidth="3"/>
    </>}
    {kind === 'social' && <>
      <path d="M-100-178Q-84-245-10-245Q61-246 82-183Z" fill={orange}/>
      <path d="M-41-182Q28-207 127-190Q99-163-41-182Z" fill={ink}/>
      <path d="M-7-243Q21-221 20-198" fill="none" strokeWidth="3"/>
    </>}
    {kind === 'correspondent' && <>
      <path d="M-112-181q9-68 112-62q94 5 108 66Z" fill={buff}/>
      <path d="M-132-177q124-24 254-1" fill="none" strokeWidth="9"/>
      <path d="M-39-222l74-2 2 40-74 2Z" fill={paper}/>
      <path d="M-21-209h38m-38 13H6" strokeWidth="3"/>
    </>}
  </g>;
}

/** One paper body, seven silhouettes. Legs and contact shadows stay on the table plane. */
export default function RecapCharacterArt({kind, direction}: {kind:CharacterKind; direction:CharacterDirection}) {
  const pocket = direction === 'pocket';
  const id = useId();
  const pose = poses[kind];
  const suit = kind === 'sponsor' ? CHARACTER_HEART : CHARACTER_SPADE;
  const suitInk = kind === 'sponsor' ? suitRed : ink;
  return <g strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <clipPath id={`${id}-body`}>{pocket ? <circle r="167"/> : <path d={card}/>}</clipPath>
      <pattern id={`${id}-ink`} width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1.2" fill={ink}/><circle cx="6" cy="6" r="1.2" fill={ink}/>
      </pattern>
    </defs>
    <ellipse cx="399" cy="565" rx={kind === 'marathoner' ? 216 : 191} ry="17" fill={ink} opacity=".07"/>
    {[pose.left, pose.right].map(([x,y], index) => y >= 538 &&
      <ellipse key={x} cx={x + (index === 0 ? -14 : 14)} cy={y + 19} rx="49" ry="8" fill={`url(#${id}-ink)`} opacity=".52"/>)}
    <path d={pose.legs} fill="none" stroke={ink} strokeWidth="13"/>
    <Shoe at={pose.left} left/><Shoe at={pose.right}/>
    <g transform={`translate(400 303) rotate(${pose.tilt})`}>
      <path d={pose.arms} fill="none" stroke={ink} strokeWidth="12"/>
      {pocket ? <>
        <circle cx="-3" cy="7" r="171" fill={ink}/>
        <circle r="167" fill={buff} stroke={ink} strokeWidth="5"/>
        <circle r="150" fill="none" stroke={paper} strokeWidth="17" strokeDasharray="32 27"/>
        <circle r="126" fill={paper} stroke={ink} strokeWidth="3"/>
      </> : <>
        <path d={card} transform="translate(-4 7)" fill={ink}/>
        <path d={card} fill={paper} stroke={ink} strokeWidth="5"/>
        <path d="M-137 62Q-134 154 91 178L-111 187Q-147 188-147 152Z" fill={`url(#${id}-ink)`} opacity=".48"/>
      </>}
      <g clipPath={`url(#${id}-body)`}>
        {kind === 'mayor' && <>
          <path d="m-170 67 338 91-9 33-338-92Z" fill={orange}/>
          <circle cx="-89" cy="104" r="15" fill={paper} stroke={ink} strokeWidth="3"/>
          <path d="m-96 104 5 5 9-11" fill="none" stroke={ink} strokeWidth="3"/>
        </>}
        {kind === 'encore' && <>
          <path d="M-168 114Q0 172 168 114V185Q0 232-168 185Z" fill={ink}/>
          <path d="M-4 149-27 135v29l23-10m8-5 23-14v29L4 154" fill={buff}/>
          <circle cy="151" r="7" fill={orange}/>
        </>}
        {(kind === 'encore' || kind === 'marathoner') &&
          <path d={pocket ? 'M-160-111Q0-208 160-111v-32Q0-237-160-143Z' : 'M-145-146Q0-180 146-149v-29Q0-213-145-175Z'} fill={kind === 'encore' ? ink : orange} stroke={ink} strokeWidth="4"/>}
      </g>
      <path d={suit} fill={suitInk} transform="translate(-50 19) scale(4.15)"/>
      {kind === 'sponsor' && <path d="M-37-143v40l37-17 37 17v-40L0-127Z" fill={ink}/>}
      {kind === 'marathoner' && <g transform={pocket ? 'translate(101 -124)' : 'translate(141 -161)'} fill={orange} stroke={ink} strokeWidth="4">
        <path d="M0 0Q31-28 65-22L40-3Z"/><path d="M0 0Q32-4 61 15L38 35Z"/>
      </g>}
      <Headwear kind={kind} pocket={pocket}/>
      {!pocket && [false, true].map(flipped => {
        const baseline = flipped && kind === 'encore' ? -90 : flipped && kind === 'mayor' ? -97 : -111;
        return <g key={String(flipped)} transform={flipped ? 'rotate(180)' : undefined} fill={suitInk}>
          <text x="-119" y={baseline} fontFamily="Georgia,serif" fontSize="40" fontWeight="700">A</text>
          <path d={suit} transform={`translate(-116 ${baseline + 5}) scale(1.02)`}/>
        </g>;
      })}
      {kind === 'social' ? <path d="M-84-82Q-48-91-10-78L-17-46Q-50-31-73-49ZM10-78Q47-91 84-82L73-49Q50-31 17-46ZM-12-77h24v8h-24Z" fill={ink}/> : <>
        {kind === 'encore' ? <path d="M-59-56q15-20 33 0" fill="none" stroke={ink} strokeWidth="6"/> : <ellipse cx={kind === 'correspondent' ? -53 : -40} cy="-58" rx="10" ry={kind === 'marathoner' ? 14 : 21} fill={ink}/>}
        <ellipse cx={kind === 'correspondent' ? 25 : 40} cy="-60" rx="10" ry={kind === 'marathoner' ? 14 : 21} fill={ink}/>
      </>}
      {kind === 'correspondent' && <path d="M-10-61a30 30 0 1 0-60 0 30 30 0 1 0 60 0m20 0a30 30 0 1 0 60 0 30 30 0 1 0-60 0m-20 0q10-8 20 0" fill="none" stroke={ink} strokeWidth="5"/>}
      {kind === 'baron' && <g fill="none" stroke={ink}><circle cx="40" cy="-60" r="30" strokeWidth="5"/><path d="M68-50q37 61 17 126" strokeWidth="3"/></g>}
      {kind === 'marathoner' && <path d="M-58-83l33 6m49-8 31-5" stroke={ink} strokeWidth="6"/>}
      {kind === 'sponsor' && <path d="M-56-83q19-13 34-4" fill="none" stroke={ink} strokeWidth="5"/>}
      <path d={expressions[kind]} fill={kind === 'encore' ? ink : 'none'} stroke={ink} strokeWidth="5"/>
      <PropsAndHands key={kind} kind={kind}/>
    </g>
  </g>;
}
