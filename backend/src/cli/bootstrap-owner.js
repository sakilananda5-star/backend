const { StringDecoder } = require('node:string_decoder');
const { AuthRepository } = require('../repositories/auth.repository');
const { bootstrapOwner } = require('../services/owner-bootstrap.service');

function readHiddenPassword(prompt, input = process.stdin, output = process.stdout) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return Promise.reject(new Error('Bootstrap Owner harus dijalankan dari terminal interaktif.'));
  }

  return new Promise((resolve, reject) => {
    let password = '';
    const decoder = new StringDecoder('utf8');

    function finish(error) {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      output.write('\n');

      if (error) {
        reject(error);
      } else {
        resolve(password);
      }
    }

    function onData(data) {
      for (const character of decoder.write(data)) {
        if (character === '\u0003') {
          finish(new Error('Bootstrap Owner dibatalkan.'));
          return;
        }

        if (character === '\r' || character === '\n') {
          finish();
          return;
        }

        if (character === '\u007f' || character === '\b') {
          password = Array.from(password).slice(0, -1).join('');
          continue;
        }

        password += character;
      }
    }

    output.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

async function main() {
  const { pool } = require('../config/database');

  try {
    const password = await readHiddenPassword('Password Owner baru (input tersembunyi): ');
    await bootstrapOwner(new AuthRepository(pool), password);
    console.info('Akun Owner berhasil diaktifkan.');
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message.startsWith('Password Owner')
      || error.message.startsWith('Bootstrap Owner')
      || error.message.startsWith('Exactly one')
      || error.message.startsWith('Pending Owner')
      ? error.message
      : 'Bootstrap Owner gagal. Periksa konfigurasi dan koneksi database lokal.');
    process.exitCode = 1;
  });
}

module.exports = {
  main,
  readHiddenPassword
};
