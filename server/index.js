
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomBytes } from 'crypto';

const app = express();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: true,
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 10;

const rooms = new Map();
const players = new Map();
const validFighters = new Set(['void-mage', 'brawler', 'gambler']);

function makeCode() {
  return randomBytes(3).toString('hex').toUpperCase();
}

function cleanName(name) {
  return String(name || 'Player')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 20) || 'Player';
}

function cleanFighter(fighter) {
  const id = String(fighter || '');
  return validFighters.has(id) ? id : 'void-mage';
}

function publicRooms() {
  return [...rooms.values()]
    .filter(room => !room.isPrivate)
    .map(room => ({
      id: room.id,
      name: room.name,
      players: room.members.size,
      maxPlayers: room.maxPlayers
    }));
}

function updateLobbies() {
  io.emit('lobbies:update', publicRooms());
}

function updateMembers(room) {
  io.to(room.id).emit(
    'room:members',
    [...room.members.values()].map(player => ({
      name: player.name,
      fighter: player.fighter
    }))
  );
}

function leaveRoom(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;

  const room = rooms.get(roomId);

  if (room) {
    room.members.delete(socket.id);
    socket.leave(roomId);

    if (room.members.size === 0) {
      rooms.delete(roomId);
    } else {
      if (room.ownerId === socket.id) {
        room.ownerId = room.members.keys().next().value;
      }
      updateMembers(room);
    }
  }

  socket.data.roomId = null;
  updateLobbies();
}

function joinRoom(socket, room, player) {
  if (!room) {
    socket.emit('room:error', 'Room not found.');
    return;
  }

  if (room.members.size >= room.maxPlayers && !room.members.has(socket.id)) {
    socket.emit('room:error', 'This room is full.');
    return;
  }

  leaveRoom(socket);

  const member = {
    uid: String(player.uid || socket.id).slice(0, 100),
    name: cleanName(player.name),
    fighter: cleanFighter(player.fighter)
  };

  room.members.set(socket.id, member);
  socket.data.roomId = room.id;
  socket.join(room.id);

  socket.emit('room:joined', {
    name: room.name,
    isPrivate: room.isPrivate,
    code: room.code,
    maxPlayers: room.maxPlayers,
    members: [...room.members.values()]
  });

  updateMembers(room);
  updateLobbies();
}

function createRoom(socket, player, isPrivate) {
  const id = randomBytes(8).toString('hex');

  const room = {
    id,
    name: isPrivate ? 'Private Match' : 'Public Match',
    isPrivate,
    code: isPrivate ? makeCode() : null,
    ownerId: socket.id,
    maxPlayers: MAX_PLAYERS,
    members: new Map()
  };

  rooms.set(id, room);
  joinRoom(socket, room, player);

  if (isPrivate) {
    socket.emit('room:joined', {
      name: room.name,
      isPrivate: true,
      code: room.code,
      maxPlayers: room.maxPlayers,
      members: [...room.members.values()]
    });
  }
}

io.on('connection', socket => {
  console.log('Player connected:', socket.id);

  socket.on('profile:hello', profile => {
    const player = {
      uid: String(profile?.uid || '').slice(0, 100),
      name: cleanName(profile?.name)
    };

    players.set(socket.id, player);
  });

  socket.on('lobbies:list', () => {
    socket.emit('lobbies:update', publicRooms());
  });

  socket.on('room:join-public', data => {
    const room = rooms.get(data?.id);

    if (!room || room.isPrivate) {
      socket.emit('room:error', 'Public room not found.');
      return;
    }

    joinRoom(socket, room, data?.player || {});
  });

  socket.on('room:quick-play', data => {
    const room = [...rooms.values()].find(
      r => !r.isPrivate && r.members.size < r.maxPlayers
    );

    if (room) {
      joinRoom(socket, room, data?.player || {});
    } else {
      createRoom(socket, data?.player || {}, false);
    }
  });

  socket.on('room:create-private', data => {
    createRoom(socket, data?.player || {}, true);
  });

  socket.on('room:join-private', data => {
    const code = String(data?.code || '')
      .trim()
      .toUpperCase();

    const room = [...rooms.values()].find(
      r => r.isPrivate && r.code === code
    );

    if (!room) {
      socket.emit('room:error', 'Invalid room code.');
      return;
    }

    joinRoom(socket, room, data?.player || {});
  });

  socket.on('room:start', () => {
    const room = rooms.get(socket.data.roomId);

    if (!room || room.ownerId !== socket.id) {
      socket.emit('room:error', 'Only the room owner can start.');
      return;
    }

    if (room.members.size < 2) {
      socket.emit('room:error', 'Waiting for another player.');
      return;
    }

    io.to(room.id).emit('match:started');
  });

  socket.on('friend:request', () => {
    socket.emit(
      'friend:notice',
      'Friend requests are not implemented yet.'
    );
  });

  socket.on('disconnect', () => {
    leaveRoom(socket);
    players.delete(socket.id);
    console.log('Player disconnected:', socket.id);
  });
});

app.get('/', (req, res) => {
  res.send('Sorcerer Showdown server is running!');
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
