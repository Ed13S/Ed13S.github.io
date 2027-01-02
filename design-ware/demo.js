// Swaps a screenshot for the live app when "Try it here" is pressed.
document.querySelectorAll('.demo').forEach(box => box.querySelector('button').addEventListener('click', () => {
    const frame = document.createElement('iframe');
    frame.src = box.dataset.src;
    frame.title = 'Live app preview';
    frame.allow = 'clipboard-write; fullscreen';
    box.replaceChildren(frame);
}));
