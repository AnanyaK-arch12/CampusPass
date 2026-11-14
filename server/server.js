
import process from "node:process";
import express from "express";
import cors from "cors";
import QRCode from "qrcode";
import { randomUUID } from "node:crypto";

const app = express();

app.use(cors());
app.use(express.json());

const sessions = new Map();
const teacherPairings = new Map();

const DEMO_MODE = false;

const RADIUS_METRES = 50;
const MAX_GPS_ACCURACY = 50;

const QR_VALIDITY = 5 * 60 * 1000;
const PAIRING_VALIDITY = 5 * 60 * 1000;

// Calculate distance between two GPS coordinates
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371000;

    const toRadians = (degrees) => degrees * Math.PI / 180;

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    const safeA = Math.min(1, Math.max(0, a));

    return 2 * R * Math.atan2(
        Math.sqrt(safeA),
        Math.sqrt(1 - safeA)
    );
}

// Validate GPS coordinates
function validCoordinates(lat, lon) {
    return (
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lon) <= 180
    );
}

// Generate the final student attendance QR
async function generateAttendanceSession(
    teacherLat,
    teacherLon,
    teacherAccuracy
) {
    const token = randomUUID();
    const managementKey = randomUUID();
    const expiresAt = Date.now() + QR_VALIDITY;

    const frontendUrl = (
        process.env.FRONTEND_URL ||
        "http://localhost:5173"
    ).replace(/\/+$/, "");

    const studentUrl =
        `${frontendUrl}/student?token=${token}`;

    const qrCode = await QRCode.toDataURL(studentUrl);

    const session = {
        managementKey,
        teacherLat,
        teacherLon,
        teacherAccuracy,
        expiresAt,
        attendance: new Set(),
        records: []
    };

    sessions.set(token, session);

    return {
        token,
        managementKey,
        qrCode,
        expiresAt,
        teacherAccuracy
    };
}

// =====================================================
// 1. LAPTOP CREATES A TEMPORARY TEACHER PAIRING QR
// =====================================================

app.post("/api/teacher-pairing/start", async (req, res) => {
    try {
        const pairId = randomUUID();
        const pairSecret = randomUUID();
        const phoneSecret = randomUUID();

        const expiresAt = Date.now() + PAIRING_VALIDITY;

        const frontendUrl = (
            process.env.FRONTEND_URL ||
            "http://localhost:5173"
        ).replace(/\/+$/, "");

        const teacherVerifyUrl =
            `${frontendUrl}/teacher-verify` +
            `?pair=${encodeURIComponent(pairId)}` +
            `&key=${encodeURIComponent(phoneSecret)}`;

        const pairingQrCode = await QRCode.toDataURL(
            teacherVerifyUrl
        );

        teacherPairings.set(pairId, {
            pairSecret,
            phoneSecret,
            expiresAt,
            status: "pending",
            attendanceSession: null
        });

        return res.json({
            success: true,
            message: "Teacher pairing QR created.",
            pairId,
            pairSecret,
            pairingQrCode,
            expiresAt
        });

    } catch (error) {
        console.error("Pairing creation error:", error);

        return res.status(500).json({
            success: false,
            message: "Could not create teacher pairing QR."
        });
    }
});

// =====================================================
// 2. TEACHER PHONE SUBMITS ITS GPS LOCATION
// =====================================================

app.post("/api/teacher-pairing/submit", async (req, res) => {
    const {
        pairId,
        phoneSecret,
        teacherLat,
        teacherLon,
        teacherAccuracy
    } = req.body || {};

    if (
        typeof pairId !== "string" ||
        typeof phoneSecret !== "string" ||
        !validCoordinates(teacherLat, teacherLon)
    ) {
        return res.status(400).json({
            success: false,
            message: "Valid pairing information and GPS coordinates are required."
        });
    }

    const pairing = teacherPairings.get(pairId);

    if (!pairing) {
        return res.status(404).json({
            success: false,
            message: "Teacher pairing not found."
        });
    }

    // Verify the temporary phone key
    if (pairing.phoneSecret !== phoneSecret) {
        return res.status(403).json({
            success: false,
            message: "Teacher verification access denied."
        });
    }

    // Check pairing expiry
    if (Date.now() > pairing.expiresAt) {
        teacherPairings.delete(pairId);

        return res.status(410).json({
            success: false,
            message: "Teacher pairing QR expired. Please try again."
        });
    }

    // Prevent repeated submissions
    if (pairing.status !== "pending") {
        return res.status(409).json({
            success: false,
            message: "Teacher pairing has already been submitted."
        });
    }

    // Enforce teacher GPS accuracy
    if (
        !Number.isFinite(teacherAccuracy) ||
        teacherAccuracy < 0 ||
        teacherAccuracy > MAX_GPS_ACCURACY
    ) {
        return res.status(422).json({
            success: false,
            message: "Teacher GPS accuracy must be 50 metres or better.",
            teacherAccuracy
        });
    }

    // Mark as processing to prevent simultaneous submissions
    pairing.status = "processing";

    try {
        const attendanceSession = await generateAttendanceSession(
            teacherLat,
            teacherLon,
            teacherAccuracy
        );

        pairing.status = "completed";

        // Pairing remains available until the attendance QR expires
        pairing.expiresAt = attendanceSession.expiresAt;

        pairing.attendanceSession = attendanceSession;

        return res.json({
            success: true,
            message: "Teacher location verified. Attendance QR generated."
        });

    } catch (error) {
        pairing.status = "pending";

        console.error("Teacher GPS submission error:", error);

        return res.status(500).json({
            success: false,
            message: "Could not generate attendance QR."
        });
    }
});

// =====================================================
// 3. LAPTOP CHECKS THE PHONE PAIRING STATUS
// =====================================================

app.get("/api/teacher-pairing/status/:pairId", (req, res) => {
    const { pairId } = req.params;

    const pairSecret = req.headers["x-pair-secret"];

    const pairing = teacherPairings.get(pairId);

    if (!pairing) {
        return res.status(404).json({
            success: false,
            message: "Teacher pairing not found."
        });
    }

    // Verify laptop access
    if (
        !pairSecret ||
        pairSecret !== pairing.pairSecret
    ) {
        return res.status(403).json({
            success: false,
            message: "Pairing access denied."
        });
    }

    if (Date.now() > pairing.expiresAt) {
        teacherPairings.delete(pairId);

        return res.status(410).json({
            success: false,
            message: "Teacher pairing expired."
        });
    }

    if (pairing.status === "pending") {
        return res.json({
            success: true,
            status: "pending"
        });
    }

    if (pairing.status === "processing") {
        return res.json({
            success: true,
            status: "processing"
        });
    }

    return res.json({
        success: true,
        status: "completed",
        attendanceSession: pairing.attendanceSession
    });
});

// =====================================================
// 4. EXISTING DIRECT ATTENDANCE SESSION ENDPOINT
// Kept for backward compatibility
// =====================================================

app.post("/api/attendance/start", async (req, res) => {
    try {
        const {
            teacherLat,
            teacherLon,
            teacherAccuracy
        } = req.body || {};

        if (!validCoordinates(teacherLat, teacherLon)) {
            return res.status(400).json({
                message: "Valid teacher GPS coordinates are required."
            });
        }

        if (
            !Number.isFinite(teacherAccuracy) ||
            teacherAccuracy < 0 ||
            teacherAccuracy > MAX_GPS_ACCURACY
        ) {
            return res.status(422).json({
                message: "Teacher GPS accuracy must be 50 metres or better."
            });
        }

        const attendanceSession = await generateAttendanceSession(
            teacherLat,
            teacherLon,
            teacherAccuracy
        );

        return res.json({
            success: true,
            message: "Attendance session started.",
            ...attendanceSession
        });

    } catch (error) {
        console.error("Session creation error:", error);

        return res.status(500).json({
            message: "Could not generate QR code."
        });
    }
});

// =====================================================
// 5. STUDENT MARKS ATTENDANCE
// =====================================================

app.post("/api/attendance/verify", (req, res) => {
    const {
        token,
        studentLat,
        studentLon,
        studentId,
        studentAccuracy
    } = req.body || {};

    if (
        !token ||
        typeof studentId !== "string" ||
        !studentId.trim() ||
        !validCoordinates(studentLat, studentLon)
    ) {
        return res.status(400).json({
            success: false,
            message: "Valid token, student ID and GPS location are required."
        });
    }

    const session = sessions.get(token);

    if (!session) {
        return res.status(404).json({
            success: false,
            message: "Invalid attendance QR code."
        });
    }

    // Check QR expiry
    if (Date.now() > session.expiresAt) {
        sessions.delete(token);

        return res.status(410).json({
            success: false,
            message: "QR code expired. Attendance not marked."
        });
    }

    const cleanStudentId = studentId.trim();

    // Calculate distance from teacher
    const distance = calculateDistance(
        session.teacherLat,
        session.teacherLon,
        studentLat,
        studentLon
    );

    // Real GPS verification
    if (!DEMO_MODE) {

        // Validate teacher and student GPS accuracy
        if (
            !Number.isFinite(session.teacherAccuracy) ||
            !Number.isFinite(studentAccuracy) ||
            session.teacherAccuracy < 0 ||
            studentAccuracy < 0 ||
            session.teacherAccuracy > MAX_GPS_ACCURACY ||
            studentAccuracy > MAX_GPS_ACCURACY
        ) {
            return res.status(422).json({
                success: false,
                message: "GPS signal is too inaccurate.",
                teacherAccuracy: session.teacherAccuracy,
                studentAccuracy
            });
        }

        // Enforce 50-metre attendance radius
        if (distance > RADIUS_METRES) {
            return res.status(403).json({
                success: false,
                message: "You are not in the same location as your teacher.",
                distance: Math.round(distance),
                teacherAccuracy: session.teacherAccuracy,
                studentAccuracy
            });
        }
    }

    // Prevent duplicate attendance
    if (session.attendance.has(cleanStudentId)) {
        return res.status(409).json({
            success: false,
            message: "Attendance already marked.",
            distance: DEMO_MODE ? null : Math.round(distance)
        });
    }

    const markedAt = new Date().toISOString();

    session.attendance.add(cleanStudentId);

    const record = {
        studentId: cleanStudentId,
        markedAt,
        distance: DEMO_MODE ? null : Math.round(distance),
        studentAccuracy: Number.isFinite(studentAccuracy)
            ? studentAccuracy
            : null,
        locationVerification: DEMO_MODE
            ? "SIMULATED - DEMO MODE"
            : "GPS VERIFIED"
    };

    session.records.push(record);

    return res.json({
        success: true,
        message: DEMO_MODE
            ? "Attendance marked successfully! (DEMO MODE)"
            : "Attendance marked successfully!",
        distance: record.distance,
        markedAt,
        teacherAccuracy: session.teacherAccuracy,
        studentAccuracy: record.studentAccuracy,
        locationVerification: record.locationVerification
    });
});

// =====================================================
// 6. TEACHER RETRIEVES ATTENDANCE RECORDS
// =====================================================

app.get("/api/attendance/list/:token", (req, res) => {
    const { token } = req.params;

    const managementKey = req.headers["x-teacher-key"];

    const session = sessions.get(token);

    if (!session) {
        return res.status(404).json({
            message: "Attendance session not found."
        });
    }

    // Verify teacher management key
    if (
        !managementKey ||
        managementKey !== session.managementKey
    ) {
        return res.status(403).json({
            message: "Teacher access denied."
        });
    }

    return res.json({
        success: true,
        total: session.records.length,
        records: session.records,
        teacherAccuracy: session.teacherAccuracy,
        expiresAt: session.expiresAt
    });
});

// =====================================================
// 7. BACKEND HEALTH CHECK
// =====================================================

app.get("/", (req, res) => {
    res.send("CampusPass Backend is Running!");
});

// =====================================================
// 8. START SERVER
// =====================================================

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`CampusPass server running on port ${PORT}`);
});
