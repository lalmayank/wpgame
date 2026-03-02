const express = require('express');
const app = express();
const http = require('http');
const server = http.createServer(app);
const { Server } = require("socket.io");
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.enable('trust proxy'); // Important for tunnels/proxies

app.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Range");
    next();
});

app.use(express.static(__dirname, {
    setHeaders: function (res, path, stat) {
        res.set('Access-Control-Allow-Origin', '*');
        res.set('Cross-Origin-Resource-Policy', 'cross-origin'); // Explicitly allow cross-origin reads
        
        if (path.endsWith('.glb') || path.endsWith('.gltf')) {
            res.set('Content-Type', 'model/gltf-binary');
        }
        if (path.endsWith('.exr')) {
            res.set('Content-Type', 'image/x-exr');
        }
    }
}));

app.get('/', (req, res) => {
  res.sendFile(__dirname + '/index.html');
});

// Explicitly handle large file paths with spaces if express.static misses them (it shouldn't, but safe fallback)
app.get('/black_hole%20(1).glb', (req, res) => {
    res.sendFile(__dirname + '/black_hole (1).glb');
});

const rooms = {};

io.on('connection', (socket) => {
  console.log('User connected: ' + socket.id);
  
  socket.roomId = null;

  socket.on('createRoom', () => {
      let code = Math.floor(1000 + Math.random() * 9000).toString();
      // Ensure unique code
      while(rooms[code]) {
          code = Math.floor(1000 + Math.random() * 9000).toString();
      }
      rooms[code] = {
          players: {},
          raceActive: false
      };
      
      joinRoom(socket, code);
      socket.emit('roomCreated', code);
      console.log(`Room created: ${code} by ${socket.id}`);
  });

  socket.on('joinRoom', (code) => {
      if (rooms[code]) {
          joinRoom(socket, code);
          socket.emit('roomJoined', code);
          console.log(`User ${socket.id} joined room ${code}`);
      } else {
          socket.emit('roomError', 'Invalid Room Code');
      }
  });

  function joinRoom(socket, roomId) {
      if (socket.roomId) {
          leaveRoom(socket);
      }
      
      socket.join(roomId);
      socket.roomId = roomId;

      // Initialize player state
      rooms[roomId].players[socket.id] = {
          rotation: 0,
          lean: 0,
          steering: 0,
          x: 0, 
          y: 0, 
          z: 0,
          playerId: socket.id,
          color: Math.random() * 0xffffff
      };

      // Send current state to new player
      socket.emit('currentPlayers', rooms[roomId].players);
      
      // Notify others in room
      socket.to(roomId).emit('newPlayer', rooms[roomId].players[socket.id]);
  }

  function leaveRoom(socket) {
      const roomId = socket.roomId;
      if (roomId && rooms[roomId] && rooms[roomId].players[socket.id]) {
          delete rooms[roomId].players[socket.id];
          socket.to(roomId).emit('disconnectPlayer', socket.id);
          socket.leave(roomId);
          
          // Cleanup empty room
          if (Object.keys(rooms[roomId].players).length === 0) {
              delete rooms[roomId];
          }
      }
      socket.roomId = null;
  }

  socket.on('disconnect', () => {
    console.log('User disconnected: ' + socket.id);
    leaveRoom(socket);
  });

  socket.on('playerMovement', (movementData) => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId] && rooms[roomId].players[socket.id]) {
        const p = rooms[roomId].players[socket.id];
        // Only update if movement data is valid
        if(movementData) {
            p.x = movementData.x;
            p.y = movementData.y;
            p.z = movementData.z;
            p.rotation = movementData.rotation;
            p.lean = movementData.lean;
            p.steering = movementData.steering;
            
            // Broadcast to room excluding sender
            socket.to(roomId).emit('playerMoved', p);
        }
    }
  });

  socket.on('startRace', () => {
      const roomId = socket.roomId;
      if(roomId && rooms[roomId]) {
          // Generate Random Checkpoint 2-4km away
          // We can use polar coordinates to ensure distance
          const dist = 2000 + Math.random() * 2000; // 2000-4000 meters
          const angle = Math.random() * Math.PI * 2;
          
          const cx = Math.cos(angle) * dist;
          const cz = Math.sin(angle) * dist;
          
          rooms[roomId].raceActive = true;
          rooms[roomId].raceCheckpoint = { x: cx, z: cz };
          
          io.to(roomId).emit('raceStarted', { x: cx, z: cz });
      }
  });

  socket.on('reachedCheckpoint', () => {
      const roomId = socket.roomId;
      if(roomId && rooms[roomId] && rooms[roomId].raceActive) {
          rooms[roomId].raceActive = false;
          io.to(roomId).emit('raceFinished', { winnerId: socket.id });
      }
  });

  socket.on('changeTheme', (theme) => {
      const roomId = socket.roomId;
      if(roomId && rooms[roomId]) {
          rooms[roomId].theme = theme;
          socket.to(roomId).emit('themeChanged', theme);
      }
  });
});

server.listen(3000, () => {
  console.log('listening on *:3000');
});