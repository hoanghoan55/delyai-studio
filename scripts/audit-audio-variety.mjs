import fs from 'node:fs';
import path from 'node:path';

export function auditAudioVariety(projectsDir = 'projects') {
  const dirs = fs.readdirSync(projectsDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.'))
    .map(d => d.name);

  const results = [];
  const genreCount = {};
  let totalSfxCount = 0;
  let totalUniqueSfx = 0;
  let maxConsecutiveDupsOverall = 0;

  for (const name of dirs) {
    const p = path.join(projectsDir, name, 'audio-plan.json');
    if (!fs.existsSync(p)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      const plan = raw.authored || raw;
      const sections = plan.sections || [];
      const s0 = sections[0] || {};
      const style = s0.arrangement?.style || (s0.bgmId ? `bgm:${s0.bgmId}` : 'custom');
      genreCount[style] = (genreCount[style] || 0) + 1;

      const cues = plan.cues || [];
      const events = plan.events || [];
      const sfxList = cues.length ? cues : events.filter(e => e.bus === 'sfx' || e.actionType || e.sampleId);
      const uniqueTypes = new Set(sfxList.map(e => e.actionType || e.sampleId || 'custom'));

      // Count consecutive duplicates
      let maxConsecutive = 0;
      let curConsecutive = 1;
      for (let i = 1; i < sfxList.length; i++) {
        const prevKey = sfxList[i - 1].actionType || sfxList[i - 1].sampleId;
        const curKey = sfxList[i].actionType || sfxList[i].sampleId;
        if (prevKey && curKey && prevKey === curKey) {
          curConsecutive++;
          if (curConsecutive > maxConsecutive) maxConsecutive = curConsecutive;
        } else {
          curConsecutive = 1;
        }
      }

      totalSfxCount += sfxList.length;
      totalUniqueSfx += uniqueTypes.size;
      if (maxConsecutive > maxConsecutiveDupsOverall) maxConsecutiveDupsOverall = maxConsecutive;

      results.push({
        project: name,
        style,
        hasArc: !!s0.arrangement?.arc?.length,
        sfxCount: sfxList.length,
        uniqueSfx: uniqueTypes.size,
        maxConsecutive
      });
    } catch {}
  }

  const avgSfx = results.length ? (totalSfxCount / results.length).toFixed(1) : 0;
  const avgUnique = results.length ? (totalUniqueSfx / results.length).toFixed(1) : 0;

  return {
    totalAudited: results.length,
    genreDistribution: genreCount,
    avgSfxPerVideo: Number(avgSfx),
    avgUniqueSfxPerVideo: Number(avgUnique),
    maxConsecutiveDupsOverall,
    projects: results
  };
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const audit = auditAudioVariety();
  console.log('=== AUDIO VARIETY AUDIT REPORT ===');
  console.log('Total projects audited:', audit.totalAudited);
  console.log('Genre distribution:', JSON.stringify(audit.genreDistribution, null, 2));
  console.log('Avg SFX per video:', audit.avgSfxPerVideo);
  console.log('Avg Unique SFX types per video:', audit.avgUniqueSfxPerVideo);
  console.log('Max consecutive duplicate SFX found:', audit.maxConsecutiveDupsOverall);
}
