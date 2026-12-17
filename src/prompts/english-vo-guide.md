# English Voiceover & Kinetic Typography Guide (ElevenLabs Eleven v4)

## Broadcast-Ready Spoken English
- Write natural, rhythmic spoken English (not stiff essay prose or literal translations). Vary sentence length: pair 8–15 word narrative sentences with sharp 3–6 word turning-point punchlines.
- Use natural contractions (`it's`, `don't`, `that's`, `here's`) unless the genre is formal documentary or newsroom briefing.
- Format numbers and currency naturally so TTS speaks them fluidly and captions stay clean (`$2.4 billion`, `85%`, `1999` — avoid raw URLs, hashtags, or markdown symbols).
- Strip stage directions from `utterances[].text` — keep visual directions strictly inside `beats[].evidence` and `scenes[].visual`.

## On-Screen Typography (`title`, `hud`, `lines[].on`, `templateProps`)
- Keep all on-screen text 100% English: `2–5 words` for main headlines/numbers, `5–10 words` max for supporting sublabels.
- Use idiomatic UI/editorial labels (`Step 01`, `Before`, `After`, `Key Takeaway`, `Verified`, `2.4x Faster`) — never mix Vietnamese boilerplate into English screens.
