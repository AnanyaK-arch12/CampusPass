
import { useState, useEffect } from "react";
import Student from "./Student";
import TeacherVerify from "./TeacherVerify";
import "./App.css";

const API_URL = "https://campuspass-oitp.onrender.com";

function App() {
    const [qrCode, setQrCode] = useState("");
    const [expiresAt, setExpiresAt] = useState(null);
    const [remaining, setRemaining] = useState(0);

    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState("");

    const [token, setToken] = useState("");
    const [managementKey, setManagementKey] = useState("");
    const [teacherAccuracy, setTeacherAccuracy] = useState(null);

    // Temporary teacher pairing information
    const [pairingQrCode, setPairingQrCode] = useState("");
    const [pairId, setPairId] = useState("");
    const [pairSecret, setPairSecret] = useState("");
    const [pairingExpiresAt, setPairingExpiresAt] = useState(null);

    // Attendance information
    const [attendanceRecords, setAttendanceRecords] = useState([]);
    const [totalStudents, setTotalStudents] = useState(0);
    const [listError, setListError] = useState("");

    // Active countdown: pairing QR or attendance QR
    const activeExpiry = expiresAt || pairingExpiresAt;

    // Countdown timer
    useEffect(() => {
        if (!activeExpiry) return;

        const updateTimer = () => {
            const seconds = Math.max(
                0,
                Math.ceil((activeExpiry - Date.now()) / 1000)
            );

            setRemaining(seconds);
        };

        updateTimer();

        const interval = setInterval(updateTimer, 1000);

        return () => clearInterval(interval);
    }, [activeExpiry]);

    // Create a temporary teacher pairing QR
    const startAttendance = async () => {
        setLoading(true);
        setStatus("Creating teacher verification QR...");

        setQrCode("");
        setPairingQrCode("");

        setToken("");
        setManagementKey("");

        setPairId("");
        setPairSecret("");

        setExpiresAt(null);
        setPairingExpiresAt(null);

        setTeacherAccuracy(null);

        setAttendanceRecords([]);
        setTotalStudents(0);
        setListError("");

        try {
            const response = await fetch(
                `${API_URL}/api/teacher-pairing/start`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    }
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Could not create pairing QR."
                );
            }

            setPairingQrCode(data.pairingQrCode);
            setPairId(data.pairId);
            setPairSecret(data.pairSecret);
            setPairingExpiresAt(data.expiresAt);

            setStatus(
                "Scan this temporary QR using the teacher's phone to verify GPS."
            );

        } catch (error) {
            setStatus(
                error.message || "Could not connect to CampusPass server."
            );
        } finally {
            setLoading(false);
        }
    };

    // Laptop automatically checks for successful phone verification
    useEffect(() => {
        if (!pairId || !pairSecret) return;

        let cancelled = false;
        let inFlight = false;

        const checkPairing = async () => {
            if (cancelled || inFlight) return;

            inFlight = true;

            try {
                const response = await fetch(
                    `${API_URL}/api/teacher-pairing/status/${encodeURIComponent(pairId)}`,
                    {
                        method: "GET",
                        headers: {
                            "x-pair-secret": pairSecret
                        }
                    }
                );

                const data = await response.json();

                if (cancelled) return;

                if (!response.ok) {
                    if (
                        response.status === 403 ||
                        response.status === 404 ||
                        response.status === 410
                    ) {
                        setStatus(
                            data.message || "Teacher pairing expired."
                        );

                        setPairId("");
                        setPairSecret("");
                        setPairingQrCode("");
                        setPairingExpiresAt(null);
                    } else {
                        setStatus(
                            data.message || "Checking teacher verification..."
                        );
                    }

                    return;
                }

                if (data.status === "pending") {
                    setStatus(
                        "Waiting for teacher to scan the QR and verify location..."
                    );
                    return;
                }

                if (data.status === "processing") {
                    setStatus(
                        "Teacher GPS received. Generating attendance QR..."
                    );
                    return;
                }

                if (
                    data.status === "completed" &&
                    data.attendanceSession
                ) {
                    const session = data.attendanceSession;

                    setQrCode(session.qrCode);
                    setToken(session.token);
                    setManagementKey(session.managementKey);

                    setTeacherAccuracy(session.teacherAccuracy);
                    setExpiresAt(session.expiresAt);

                    setPairingQrCode("");
                    setPairingExpiresAt(null);

                    setAttendanceRecords([]);
                    setTotalStudents(0);

                    setStatus(
                        "Teacher GPS verified! Attendance QR generated successfully."
                    );

                    setPairId("");
                    setPairSecret("");
                }

            } catch {
                if (!cancelled) {
                    setStatus(
                        "Waiting for teacher verification... Checking connection."
                    );
                }
            } finally {
                inFlight = false;
            }
        };

        checkPairing();

        const interval = setInterval(checkPairing, 2000);

        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [pairId, pairSecret]);

    // Fetch attendance records every 3 seconds
    useEffect(() => {
        if (!token || !managementKey) return;

        let cancelled = false;

        const fetchAttendance = async () => {
            try {
                const response = await fetch(
                    `${API_URL}/api/attendance/list/${encodeURIComponent(token)}`,
                    {
                        headers: {
                            "x-teacher-key": managementKey
                        }
                    }
                );

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(
                        data.message || "Could not load attendance."
                    );
                }

                if (!cancelled) {
                    setAttendanceRecords(data.records || []);
                    setTotalStudents(data.total || 0);
                    setListError("");
                }

            } catch (error) {
                if (!cancelled) {
                    setListError(
                        error.message || "Could not refresh attendance records."
                    );
                }
            }
        };

        fetchAttendance();

        const interval = setInterval(fetchAttendance, 3000);

        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [token, managementKey]);

    // Phone teacher verification page
    if (window.location.pathname === "/teacher-verify") {
        return <TeacherVerify />;
    }

    // Student attendance page
    const params = new URLSearchParams(window.location.search);
    const studentToken = params.get("token");

    if (
        window.location.pathname === "/student" &&
        studentToken
    ) {
        return <Student />;
    }

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    return (
        <div className="campus-container">
            <header className="campus-header">
                <h1>CampusPass</h1>
                <p>Smart QR-Based Attendance System</p>
            </header>

            <main className="attendance-card">
                <h2>Teacher Dashboard</h2>

                <p className="status">
                    Real GPS verification enabled. Teacher location
                    is verified using a phone. Students must be within
                    50 metres.
                </p>

                <button
                    onClick={startAttendance}
                    disabled={loading || Boolean(pairId)}
                >
                    {loading
                        ? "Please wait..."
                        : pairId
                            ? "Waiting for Teacher's Phone..."
                            : "Generate Attendance QR"}
                </button>

                {status && (
                    <p className="status" role="status" aria-live="polite">
                        {status}
                    </p>
                )}

                {/* Temporary teacher pairing QR */}
                {pairingQrCode && remaining > 0 && (
                    <section className="qr-section">
                        <h3>Teacher GPS Verification</h3>

                        <p>
                            Scan this QR using the teacher's mobile phone.
                        </p>

                        <img
                            src={pairingQrCode}
                            alt="Teacher pairing QR code"
                            width="220"
                        />

                        <p className="timer">
                            Pairing expires in: {minutes}:
                            {String(seconds).padStart(2, "0")}
                        </p>

                        <p>
                            After GPS verification, the attendance QR
                            will appear here automatically.
                        </p>
                    </section>
                )}

                {/* Final attendance QR */}
                {qrCode && remaining > 0 && (
                    <section className="qr-section">
                        <h3>Student Attendance QR</h3>

                        <img
                            src={qrCode}
                            alt="Attendance QR Code"
                            width="220"
                        />

                        <p className="timer">
                            QR expires in: {minutes}:
                            {String(seconds).padStart(2, "0")}
                        </p>

                        <span className="success">
                            Attendance session active
                        </span>

                        {teacherAccuracy !== null && (
                            <p>
                                Teacher GPS accuracy: ±
                                {Math.round(teacherAccuracy)} metres
                            </p>
                        )}
                    </section>
                )}

                {/* Expired pairing QR */}
                {pairingQrCode && remaining === 0 && (
                    <p className="status">
                        Teacher pairing QR expired. Generate a new QR
                        and try again.
                    </p>
                )}

                {/* Expired attendance QR */}
                {qrCode && remaining === 0 && (
                    <p className="status">
                        Attendance QR expired. Generate a new QR
                        for the next session.
                    </p>
                )}

                {/* Live student count and attendance records */}
                {token && (
                    <section className="attendance-list">
                        <h3>Live Attendance Dashboard</h3>

                        <h2>
                            Total Students Present: {totalStudents}
                        </h2>

                        <p>
                            Attendance records refresh automatically
                            every 3 seconds.
                        </p>

                        {listError && (
                            <p role="alert">{listError}</p>
                        )}

                        {attendanceRecords.length === 0 ? (
                            <p>
                                No students have marked attendance yet.
                            </p>
                        ) : (
                            <div>
                                {attendanceRecords.map((record, index) => (
                                    <div
                                        key={`${record.studentId}-${index}`}
                                    >
                                        <p>
                                            <strong>Student ID:</strong>{" "}
                                            {record.studentId}
                                        </p>

                                        <p>
                                            <strong>Marked at:</strong>{" "}
                                            {new Date(
                                                record.markedAt
                                            ).toLocaleTimeString()}
                                        </p>

                                        <p>
                                            <strong>Distance from teacher:</strong>{" "}
                                            {record.distance == null
                                                ? "Not available"
                                                : `${record.distance} metres`}
                                        </p>

                                        <p>
                                            <strong>Location verification:</strong>{" "}
                                            {record.locationVerification ||
                                                "Not available"}
                                        </p>

                                        <p>
                                            <strong>Student GPS accuracy:</strong>{" "}
                                            {record.studentAccuracy == null
                                                ? "Unavailable"
                                                : `±${Math.round(
                                                    record.studentAccuracy
                                                )} metres`}
                                        </p>

                                        <hr />
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                )}
            </main>
        </div>
    );
}

export default App;
