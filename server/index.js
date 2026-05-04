const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

const PORT = process.env.PORT || 3001;

app.use(express.static(path.join(__dirname, '../public')));

// City climate profiles — base ranges per city
const CITY_PROFILES = {
  'Київ':         { temp: [0, 25],   wind: [2, 12],  pressure: [740, 770], rain_chance: 0.35 },
  'Харків':       { temp: [-2, 27],  wind: [3, 14],  pressure: [742, 768], rain_chance: 0.30 },
  'Одеса':        { temp: [5, 30],   wind: [4, 16],  pressure: [748, 772], rain_chance: 0.25 },
  'Дніпро':       { temp: [-1, 28],  wind: [2, 11],  pressure: [743, 769], rain_chance: 0.28 },
  'Запоріжжя':    { temp: [0, 29],   wind: [3, 13],  pressure: [744, 770], rain_chance: 0.27 },
  'Львів':        { temp: [-3, 22],  wind: [2, 10],  pressure: [736, 762], rain_chance: 0.40 },
  'Маріуполь':    { temp: [2, 28],   wind: [5, 18],  pressure: [746, 773], rain_chance: 0.22 },
  'Вінниця':      { temp: [-2, 24],  wind: [2, 10],  pressure: [739, 765], rain_chance: 0.38 },
  'Полтава':      { temp: [-1, 26],  wind: [2, 11],  pressure: [741, 768], rain_chance: 0.32 },
  'Чернівці':     { temp: [-2, 24],  wind: [2, 9],   pressure: [735, 760], rain_chance: 0.42 },
};

// Precipitation types
const PRECIPITATION = ['Ясно', 'Хмарно', 'Легкий дощ', 'Дощ', 'Гроза', 'Сніг', 'Мокрий сніг', 'Туман'];

// Per-client state: tracks each connected client's city, interval, last weather
const clientState = {};

function rand(min, max, decimals = 1) {
  return parseFloat((Math.random() * (max - min) + min).toFixed(decimals));
}

function generateWeather(city, prevData) {
  const profile = CITY_PROFILES[city] || CITY_PROFILES['Київ'];

  // Smooth transitions from previous data (weather doesn't jump instantly)
  const prevTemp = prevData?.temperature ?? rand(...profile.temp);
  const prevWind = prevData?.wind_speed ?? rand(...profile.wind);
  const prevPressure = prevData?.pressure ?? rand(...profile.pressure, 0);

  const temperature = parseFloat(Math.max(profile.temp[0], Math.min(profile.temp[1],
    prevTemp + rand(-1.5, 1.5))).toFixed(1));
  const wind_speed = parseFloat(Math.max(0, Math.min(profile.wind[1],
    prevWind + rand(-2, 2))).toFixed(1));
  const pressure = Math.round(Math.max(profile.pressure[0], Math.min(profile.pressure[1],
    prevPressure + rand(-2, 2, 0))));

  // Precipitation based on chance + temperature logic
  let precip;
  const r = Math.random();
  if (r > (1 - profile.rain_chance)) {
    if (temperature < 0) precip = Math.random() > 0.5 ? 'Сніг' : 'Мокрий сніг';
    else if (r > 0.95) precip = 'Гроза';
    else precip = Math.random() > 0.5 ? 'Дощ' : 'Легкий дощ';
  } else {
    precip = r > 0.3 ? 'Ясно' : (r > 0.15 ? 'Хмарно' : 'Туман');
  }

  const humidity = Math.min(100, Math.max(30, Math.round(
    (prevData?.humidity ?? 60) + rand(-5, 5, 0)
  )));

  return {
    city,
    temperature,
    feels_like: parseFloat((temperature - wind_speed * 0.3).toFixed(1)),
    precipitation: precip,
    pressure,
    wind_speed,
    humidity,
    timestamp: new Date().toISOString(),
  };
}

io.on('connection', (socket) => {
  console.log(`[+] Client connected: ${socket.id}`);

  clientState[socket.id] = {
    city: 'Київ',
    interval: null,
    lastWeather: null
  };

  // Client subscribes to a city with update interval
  socket.on('subscribe', ({ city, intervalSec }) => {
    const state = clientState[socket.id];
    if (!state) return;

    // Stop previous interval
    if (state.interval) clearInterval(state.interval);

    state.city = city || 'Київ';
    const ms = Math.max(2, Math.min(60, parseInt(intervalSec) || 5)) * 1000;

    console.log(`[*] ${socket.id} → ${state.city} every ${ms / 1000}s`);

    // Send immediately
    const initial = generateWeather(state.city, null);
    state.lastWeather = initial;
    socket.emit('weather_update', initial);

    // Then on interval
    state.interval = setInterval(() => {
      const weather = generateWeather(state.city, state.lastWeather);
      state.lastWeather = weather;
      socket.emit('weather_update', weather);
    }, ms);
  });

  socket.on('unsubscribe', () => {
    const state = clientState[socket.id];
    if (state?.interval) { clearInterval(state.interval); state.interval = null; }
    socket.emit('status', { message: 'Відписка від оновлень' });
  });

  socket.on('disconnect', () => {
    const state = clientState[socket.id];
    if (state?.interval) clearInterval(state.interval);
    delete clientState[socket.id];
    console.log(`[-] Client disconnected: ${socket.id}`);
  });

  // Send available cities list
  socket.emit('cities', Object.keys(CITY_PROFILES));
  socket.emit('status', { message: 'З\'єднання встановлено' });
});

httpServer.listen(PORT, () => {
  console.log(`\n⛅ Weather Monitor running at http://localhost:${PORT}`);
  console.log(`   WebSocket (Socket.IO) ready on same port\n`);
});
