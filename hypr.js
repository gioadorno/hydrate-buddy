// Tiny Hyprland IPC client (talks to the compositor's socket directly, like hyprctl).
// Used to move the avatar window, because Wayland apps can't position themselves.
const net = require('net');
const path = require('path');

const sig = process.env.HYPRLAND_INSTANCE_SIGNATURE;
const runtime = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`;
const SOCKET = sig ? path.join(runtime, 'hypr', sig, '.socket.sock') : null;

const available = () => !!SOCKET;

function request(cmd) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(SOCKET);
    let out = '';
    sock.on('connect', () => sock.write(cmd));
    sock.on('data', (d) => { out += d; });
    sock.on('end', () => resolve(out));
    sock.on('error', reject);
  });
}

async function json(cmd) {
  return JSON.parse(await request(`j/${cmd}`));
}

const cursor = () => json('cursorpos'); // {x, y} in global layout coords

async function findWindow(cls) {
  const clients = await json('clients');
  return clients.find((c) => c.class === cls && c.mapped !== false) || null;
}

function moveWindow(address, x, y) {
  const target = `address:${address}`;
  return request(
    `dispatch hl.dsp.window.move({ x = ${Math.round(x)}, y = ${Math.round(y)}, window = "${target}" })`,
  );
}

const monitors = () => json('monitors');

module.exports = { available, cursor, findWindow, moveWindow, monitors };
