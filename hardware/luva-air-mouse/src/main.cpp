// Luva air mouse: ESP32 DevKit (WROOM-32) + MPU-6050 + 2 botões, vira mouse Bluetooth.
//
// Ligações:
//   MPU-6050  VCC -> 3V3   GND -> GND   SDA -> GPIO21   SCL -> GPIO22
//   Botão clique          GPIO18 <-> GND
//   Botão clique direito  GPIO19 <-> GND
// Sem o MPU-6050 ligado, só os botões funcionam (dá para testar antes do sensor chegar).
//
// Uso: ao ligar, deixe a mão parada 1 s (mede o zero do sensor).
// Toque = clique, segurar = arrastar, os dois botões juntos = pausa/volta o movimento (LED aceso = pausado).
#include <Arduino.h>
#include <Wire.h>
#include <BleMouse.h>
#include <BLEDevice.h>
#include "botoes.h"

// Ajuste na mão: sensor deitado nas costas da mão, chip para cima, eixo X apontando para os dedos.
// Se o cursor andar trocado ou invertido, troque os eixos (0=X 1=Y 2=Z) ou o sinal.
const int EIXO_X = 2, EIXO_Y = 1;
const float SINAL_X = -1, SINAL_Y = 1;
const float PX_POR_GRAU = 20;    // girar 30° anda ~600 px
const float ZONA_MORTA = 2;      // °/s abaixo disso é tremor, não mexe
const uint32_t CONGELA_MS = 200; // cursor parado ao apertar/soltar, para o clique cair onde você mirou

const uint8_t PINOS[2] = {18, 19};
const uint8_t BOTAO_PC[2] = {MOUSE_LEFT, MOUSE_RIGHT};
const uint8_t LED = 2, MPU = 0x68;

BleMouse mouse("Luva Glass", "Glass", 100);
Botoes botoes;
bool temSensor = false, pausado = false, conectado = false;
float zero[3], resto[2];
uint32_t congelaAte = 0, antesUs = 0;

void escreve(uint8_t reg, uint8_t valor) {
  Wire.beginTransmission(MPU);
  Wire.write(reg);
  Wire.write(valor);
  Wire.endTransmission();
}

void lerGiro(float g[3]) {  // em °/s
  Wire.beginTransmission(MPU);
  Wire.write(0x43);
  Wire.endTransmission(false);
  Wire.requestFrom(MPU, (uint8_t)6);
  for (int i = 0; i < 3; i++) {
    int alto = Wire.read();  // separado: a ordem dos dois read() numa mesma expressão não é garantida
    g[i] = (int16_t)(alto << 8 | Wire.read()) / 65.5f;  // escala ±500 °/s
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LED, OUTPUT);
  for (uint8_t p : PINOS) pinMode(p, INPUT_PULLUP);
  Wire.begin(21, 22);
  Wire.beginTransmission(MPU);
  temSensor = Wire.endTransmission() == 0;
  if (temSensor) {
    escreve(0x6B, 0);     // acorda
    escreve(0x1A, 3);     // filtro ~44 Hz contra tremor
    escreve(0x1B, 0x08);  // giroscópio ±500 °/s
    delay(100);
    float g[3];
    for (int n = 0; n < 200; n++) {
      lerGiro(g);
      for (int i = 0; i < 3; i++) zero[i] += g[i] / 200;
      delay(5);
    }
  }
  Serial.println(temSensor ? "MPU-6050 ok" : "MPU-6050 nao encontrado: so botoes");
  mouse.begin();
  antesUs = micros();
}

void loop() {
  uint32_t agora = millis(), us = micros();
  float dt = (us - antesUs) / 1e6f;
  antesUs = us;

  if (mouse.isConnected() != conectado) {
    conectado = !conectado;
    Serial.println(conectado ? "conectado" : "desconectado");
    // A biblioteca não volta a anunciar sozinha; sem isso o PC não reconecta (ex.: logo após parear).
    if (!conectado) BLEDevice::startAdvertising();
  }

  // Ler a cada 10 ms já ignora o repique dos botões.
  bool a[2] = {digitalRead(PINOS[0]) == LOW, digitalRead(PINOS[1]) == LOW};
  Acao s[2];
  if (botoes.passo(a, agora, s)) congelaAte = agora + CONGELA_MS;
  for (int i = 0; i < 2; i++) {
    if (s[i] == PAUSA) pausado = !pausado;
    if (s[i] != NADA) Serial.printf("botao %d acao %d%s\n", i, s[i], conectado ? "" : " (sem conexao)");
    if (!conectado) continue;
    if (s[i] == APERTA) mouse.press(BOTAO_PC[i]);
    if (s[i] == SOLTA) mouse.release(BOTAO_PC[i]);
    if (s[i] == CLIQUE) mouse.click(BOTAO_PC[i]);
  }
  digitalWrite(LED, pausado);

  if (temSensor && !pausado && agora >= congelaAte && conectado) {
    float g[3];
    lerGiro(g);
    const int eixo[2] = {EIXO_X, EIXO_Y};
    const float sinal[2] = {SINAL_X, SINAL_Y};
    int d[2];
    for (int i = 0; i < 2; i++) {
      float v = g[eixo[i]] - zero[eixo[i]];
      if (fabsf(v) > ZONA_MORTA) resto[i] += sinal[i] * v * dt * PX_POR_GRAU;
      d[i] = constrain((int)resto[i], -127, 127);
      resto[i] -= d[i];
    }
    if (d[0] || d[1]) mouse.move(d[0], d[1]);
  } else {
    resto[0] = resto[1] = 0;
  }
  delay(10);
}
