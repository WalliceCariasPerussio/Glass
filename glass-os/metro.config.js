// Arquivos do motor entregues ao WebView como assets (wasm e modelo das mãos; o carregador .js vai como .txt)
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
for (const ext of ['wasm', 'task', 'txt']) if (!config.resolver.assetExts.includes(ext)) config.resolver.assetExts.push(ext);
module.exports = config;
