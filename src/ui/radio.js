import { SFX } from '../render/sfx.js';
// The transcript is always available. Offer speech only for installed local voices.
let current;
function localVoice() {
    return globalThis.speechSynthesis?.getVoices().find((v) => v.localService && /^en([-_]|$)/i.test(v.lang));
}
export function stopReading() {
    if (!current) return;
    const { button, label } = current;
    current = null;
    SFX.duck(false);
    button.textContent = label;
    globalThis.speechSynthesis?.cancel();
}
export function offerReading(button, transcript) {
    stopReading();
    const label = button.textContent;
    const synth = globalThis.speechSynthesis;
    const refresh = () => button.classList.toggle('hidden', !localVoice() || !globalThis.SpeechSynthesisUtterance);
    refresh();
    synth?.addEventListener('voiceschanged', refresh, { once: true });
    button.onclick = () => {
        if (current) {
            stopReading();
            return;
        }
        const voice = localVoice();
        if (!voice) return;
        const line = new SpeechSynthesisUtterance(transcript.innerText);
        line.voice = voice;
        line.lang = voice.lang;
        line.rate = 0.98;
        current = { button, label, line };
        line.onend = line.onerror = () => {
            if (current?.line === line) {
                current = null;
                SFX.duck(false);
                button.textContent = label;
            }
        };
        button.textContent = 'Stop reading';
        SFX.duck(true);
        synth.speak(line);
    };
}
const crew = {
    Mara: 'Dispatch',
    Ivo: 'Ferry 6',
    Anik: 'Archive',
};
export function radioHeader(id) {
    const name = {
        1: 'Mara',
        2: 'Mara',
        3: 'Ivo',
        4: 'Mara',
        5: 'Anik',
        6: 'Ivo',
        7: 'Anik',
        8: 'Mara',
        9: 'Ivo',
        10: 'Mara',
    }[id];

    return `<div class="radio-credit" data-voice="${name}">
      <span>${name} <em>${crew[name]}</em></span>
      <small>SENTINEL &nbsp; / &nbsp; ${String(id).padStart(2, '0')} OF 10</small></div>`;
}
