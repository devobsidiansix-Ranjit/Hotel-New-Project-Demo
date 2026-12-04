const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const app = express();
const http = require('http');
const { Server } = require('socket.io');
const server = http.createServer(app);

const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:8000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000',
    'https://hotelbhopalinn.tenontenstays.com',
    'http://hotelbhopalinn.tenontenstays.com',
    'https://hotelbhopalinn.com',
    'http://hotelbhopalinn.com',
    'https://www.hotelbhopalinn.com',
    'http://www.hotelbhopalinn.com'
];

if (process.env.FRONTEND_URL && !allowedOrigins.includes(process.env.FRONTEND_URL)) {
    allowedOrigins.push(process.env.FRONTEND_URL);
}

const checkCorsOrigin = (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) {
        return callback(null, true);
    }
    callback(null, true);
};

const io = new Server(server, {
    cors: {
        origin: checkCorsOrigin,
        methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        credentials: true
    }
});

const PORT = process.env.PORT || 8000;

// Middleware
app.use(cors({
    origin: checkCorsOrigin,
    credentials: true
}));
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
    maxAge: '7d',
    etag: true,
    lastModified: true
}));

// Socket setup
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    socket.on('disconnect', () => {
        console.log('Client disconnected');
    });
});

// Make io accessible to routes
app.set('socketio', io);

// Ensure uploads directory exists
if (!fs.existsSync('./uploads')) {
    fs.mkdirSync('./uploads');
}

// MongoDB Connection with automatic retry and post-connect seeding
const MONGO_URI = process.env.MONGO_URI;
let lastMongoError = null;

// Routes
const heroRoutes = require('./routes/heroRoutes');
const roomRoutes = require('./routes/roomRoutes');
const banquetRoutes = require('./routes/banquetRoutes');
const galleryRoutes = require('./routes/galleryRoutes');
const enquiryRoutes = require('./routes/enquiryRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const offerRoutes = require('./routes/offerRoutes');
const newsletterRoutes = require('./routes/newsletterRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const financeRoutes = require('./routes/financeRoutes');
const authRoutes = require('./routes/authRoutes');
const reelRoutes = require('./routes/reelRoutes');
const menuRoutes = require('./routes/menuRoutes');
const postRoutes = require('./routes/postRoutes');
const amendmentRoutes = require('./routes/amendmentRoutes');

const connectWithRetry = async () => {
    if (!MONGO_URI) {
        lastMongoError = 'MONGO_URI environment variable is not set.';
        console.error('MongoDB Connection Error:', lastMongoError);
        return;
    }
    try {
        await mongoose.connect(MONGO_URI, {
            serverSelectionTimeoutMS: 10000,
        });
        lastMongoError = null;
        console.log('MongoDB Connected');
        if (typeof authRoutes.seedSuperAdmin === 'function') {
            await authRoutes.seedSuperAdmin();
        }
    } catch (err) {
        lastMongoError = err.message;
        console.error('MongoDB Connection Error:', err.message);
        setTimeout(connectWithRetry, 5000);
    }
};

mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB disconnected');
});

connectWithRetry();

app.get('/api/health', (req, res) => {
    const readyState = mongoose.connection.readyState;
    res.status(readyState === 1 ? 200 : 503).json({
        status: readyState === 1 ? 'ok' : 'degraded',
        dbConnected: readyState === 1,
        readyState,
        error: readyState === 1 ? null : lastMongoError
    });
});

app.use('/api/hero-images', heroRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/banquet', banquetRoutes);
app.use('/api/event-gallery', galleryRoutes);
app.use('/api/enquiries', enquiryRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/reels', reelRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/amendments', amendmentRoutes);

// Serve frontend static build if available
const frontendDistPath = path.join(__dirname, '../frontend/dist');
const localDistPath = path.join(__dirname, 'dist');

if (fs.existsSync(frontendDistPath)) {
    app.use(express.static(frontendDistPath));
    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
        res.sendFile(path.join(frontendDistPath, 'index.html'));
    });
} else if (fs.existsSync(localDistPath)) {
    app.use(express.static(localDistPath));
    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
        res.sendFile(path.join(localDistPath, 'index.html'));
    });
} else {
    app.get('/', (req, res) => {
        res.send('Hotel Site API is running...');
    });
}

const host = process.env.PILOT_LOCAL_MODE === 'true' ? '127.0.0.2' : undefined;
server.listen(PORT, host, () => {
    console.log(`Server is running on port ${PORT}`);
});

