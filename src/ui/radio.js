// The transcript is always available. Offer speech only for installed local voices.
let current;
function localVoice() {
    return globalThis.speechSynthesis?.getVoices().find((v) => v.localService && /^en([-_]|$)/i.test(v.lang));
}
export function stopReading() {
    if (!current) return;
    const { button, label } = current;
    current = null;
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
                button.textContent = label;
            }
        };
        button.textContent = 'Stop reading';
        synth.speak(line);
    };
}
const crew = {
    Mara: ['DISPATCH', '#65ede4', 'M8 28Q5 6 22 5Q39 6 36 29L30 27L27 12L14 18L13 28Z'],
    Ivo: ['FERRY 6', '#ffce78', 'M7 16Q6 7 22 6Q38 7 37 16ZM5 15H39L27 19H9ZM13 24Q22 34 31 24L28 34H16Z'],
    Anik: ['ARCHIVE', '#bea4ff', 'M11 21Q6 19 9 14Q6 6 14 7Q18 0 25 6Q37 3 35 13Q39 17 33 21L29 14L18 17L13 15Z'],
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
    const [role, accent, hair] = crew[name];
    return `<div class="radio-credit" style="color:${accent}">
    <svg aria-hidden="true" width="48" height="48" viewBox="0 0 44 44" fill="currentColor">
    <rect width="44" height="44" rx="8" opacity=".14"/>
    <path d="M5 43Q5 36 22 33Q39 36 39 43Z M12 20Q12 8 22 9Q32 8 32 20Q32 32 22 33Q12 32 12 20"/>
    <path fill="#0b1c2f" d="${hair} M15 20h4v2h-4z M25 20h4v2h-4z"/>
    <path fill="none" stroke="currentColor" stroke-width="2" d="M6 20Q6 3 22 3Q38 3 38 20V28L26 30"/>
    <rect x="4" y="19" width="5" height="8" rx="2"/><rect x="35" y="19" width="5" height="8" rx="2"/>
    </svg><span>${name} · ${role}<small>SENTINEL &nbsp; / &nbsp; ${String(id).padStart(2, '0')} OF 10</small></span></div>`;
}
