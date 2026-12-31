// Plays the assembly scene in step with scrolling. Draws only while something changes.
import { Scene } from './scene.js';

const START = 0.1; // the box is open when the page has just loaded
const MARKS = [0.17, 0.42, 0.8, 1]; // scene time at which each step begins, and the end
const LAST = MARKS.length - 2;

const stage = document.getElementById('stage');
const canvas = stage.querySelector('canvas');
const pen = canvas.getContext('2d');
const build = document.getElementById('build');
const caps = document.getElementById('caps');
const steps = [...caps.children];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let from = 1, to = 2; // scroll positions where the steps begin and end
let now = 0, frame = 0, previous = 0, shown = -1;
let width = 0, height = 0, density = 1;

function goal() {
  if (scrollY <= from) return START + (MARKS[0] - START) * Math.max(0, scrollY / from);
  const position = Math.min(LAST + 0.999, ((scrollY - from) / (to - from)) * (LAST + 1));
  const step = Math.floor(position);
  // Each step finishes a little early and rests; the finished dresser rests longest.
  const progress = Math.min(1, (position - step) / (step === LAST ? 0.5 : 0.94));
  return MARKS[step] + (MARKS[step + 1] - MARKS[step]) * progress;
}

function draw(time) {
  const scale = Math.min(width, height * 0.95) / Scene.span(time);
  pen.setTransform(density, 0, 0, density, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.translate(width / 2, height / 2);
  pen.lineJoin = 'round';
  pen.lineWidth = Math.max(1, scale * 0.62);
  pen.strokeStyle = '#143f35';
  Scene.frame(time, (points, fill, outline) => {
    if (points.length < 3) return;
    pen.beginPath();
    points.forEach(([x, y], i) => (i ? pen.lineTo(x * scale, y * scale) : pen.moveTo(x * scale, y * scale)));
    pen.closePath();
    if (fill) { pen.fillStyle = fill; pen.fill(); }
    if (outline) pen.stroke();
  });
  let step = 0;
  while (step < LAST && time >= MARKS[step + 1] - 0.004) step++;
  if (step !== shown) {
    shown = step;
    steps.forEach((el, i) => el.classList.toggle('on', i === step));
  }
}

function tick(t) {
  const target = goal(), passed = Math.min(50, Math.max(0, t - previous));
  previous = t;
  now += (target - now) * (1 - Math.exp(-passed / (now < START ? 420 : 100)));
  if (now < START && scrollY < 5) now = Math.min(START, now + passed / 14000);
  if (Math.abs(target - now) < 0.0003) now = target;
  draw(now);
  frame = now === target ? 0 : requestAnimationFrame(tick);
}

function wake() {
  if (frame || calm.matches || now === goal()) return;
  previous = performance.now();
  frame = requestAnimationFrame(tick);
}

function measure() {
  if (calm.matches) return;
  const box = stage.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  from = Math.max(1, build.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(caps).top));
  to = from + build.offsetHeight - caps.offsetHeight;
  if (box.width !== width || box.height !== height || d !== density) {
    width = box.width; height = box.height; density = d;
    canvas.width = Math.round(width * d);
    canvas.height = Math.round(height * d);
    draw(now);
  }
  wake();
}

function setMode() {
  cancelAnimationFrame(frame);
  frame = 0; shown = -1; width = 0;
  if (scrollY > 5) now = START;
  measure();
  stage.classList.toggle('live', !calm.matches);
}

setMode();
calm.addEventListener('change', setMode);
addEventListener('scroll', wake, { passive: true });
new ResizeObserver(measure).observe(document.getElementById('track'));
