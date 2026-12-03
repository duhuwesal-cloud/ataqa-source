// تُبنى الاقتراحات من الكلمات المميّزة في العنوان والمتن عند توليد الصفحات.
const ignored = new Set('هذا هذه ذلك تلك كما الذي التي الذين الله عليه عليها عليهم رسول صلى وسلم إن أن كان كانت يكون تكون فإن إذا على إلى عن عند بين حيث بعد قبل فيها فيها فيه فيها منه منها منهم قال يقول وقال السؤال الجواب جواب سؤال أمير العالم الحزب التحرير عطاء خليل الرشتة سلسلة بسم الرحمن الرحيم ومن وقد فإن فإن وإنما أما فإن أيضا كما ولا وما لكل بعد وذلك وهناك كذلك اليوم تعالى سبحانه'.split(' '));

function tokens(text) {
  const words = text.normalize('NFKD').replace(/[\p{M}\p{Cf}ـ]/gu, '')
    .replace(/ٱ/gu, 'ا').replace(/ة/gu, 'ه').replace(/ى/gu, 'ي')
    .match(/[\p{Script=Arabic}a-z]{3,}/gu) ?? [];
  return words.map(word => word.replace(/^(?:وال|بال|فال|كال|ال)(?=.{3,}$)/u, ''))
    .filter(word => !ignored.has(word));
}

export function buildRelatedAnswers(items, titleOf) {
  const frequency = new Map();
  const profiles = items.map(item => {
    const title = new Set(tokens(titleOf(item)));
    const counts = new Map();
    for (const word of tokens(item.body)) counts.set(word, (counts.get(word) ?? 0) + 1);
    for (const word of new Set([...title, ...counts.keys()])) {
      frequency.set(word, (frequency.get(word) ?? 0) + 1);
    }
    return { item, title, counts };
  });

  const weight = word => Math.log((items.length + 1) / ((frequency.get(word) ?? 0) + 1));
  for (const profile of profiles) {
    const ranked = [...profile.counts].filter(([word]) => weight(word) >= 1.4)
      .sort(([a, countA], [b, countB]) => weight(b) * Math.log1p(countB) - weight(a) * Math.log1p(countA));
    profile.topic = new Set(ranked.slice(0, 22).map(([word]) => word));
    profile.features = new Set([...profile.title, ...profile.topic]);
  }

  return new Map(profiles.map(current => {
    const candidates = [];
    for (const candidate of profiles) {
      if (candidate === current) continue;
      let titleOverlap = 0, crossOverlap = 0, topicOverlap = 0, score = 0;
      let distinctiveTitle = false;
      for (const word of current.features) {
        if (!candidate.features.has(word)) continue;
        const relevance = weight(word);
        if (relevance < 1.4) continue;
        const inCurrentTitle = current.title.has(word);
        const inCandidateTitle = candidate.title.has(word);
        if (inCurrentTitle && inCandidateTitle) {
          titleOverlap++;
          distinctiveTitle ||= relevance >= 3.4;
          score += relevance * 4;
        } else if (inCurrentTitle || inCandidateTitle) {
          crossOverlap++;
          score += relevance * 2;
        } else {
          topicOverlap++;
          score += relevance;
        }
      }
      const qualifies = titleOverlap >= 2 || (titleOverlap && crossOverlap + topicOverlap >= 2) ||
        (distinctiveTitle && crossOverlap + topicOverlap >= 1) ||
        (crossOverlap >= 2 && topicOverlap >= 2) || (topicOverlap >= 5 && score >= 17);
      if (qualifies) candidates.push({ item: candidate.item, score });
    }
    candidates.sort((a, b) => b.score - a.score || b.item.date.localeCompare(a.item.date) || a.item.id - b.item.id);
    const seen = new Set([titleOf(current.item).trim()]);
    const selected = [];
    for (const { item } of candidates) {
      const title = titleOf(item).trim();
      if (!title || seen.has(title)) continue;
      seen.add(title);
      selected.push(item);
      if (selected.length === 3) break;
    }
    return [current.item.id, selected];
  }));
}
