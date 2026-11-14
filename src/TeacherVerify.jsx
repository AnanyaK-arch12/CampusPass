
import { useEffect, useRef, useState } from "react";

const API_URL = "https://campuspass-oitp.onrender.com";
const MAX_GPS_ACCURACY = 50;
const GPS_WAIT_TIME = 45000;

function TeacherVerify() {
    const params = new URLSearchParams(window.location.search);

    const pairId = params.get("pair");
    const phoneSecret = params.get("key");

    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState(
        "Ready to verify teacher location."
    );
    const [accuracy, setAccuracy] = useState(null);
    const [completed, setCompleted] = useState(false);

    const watchIdRef = useRef(null);
    const timerRef = useRef(null);
    const activeRef = useRef(false);
    const submittedRef = useRef(false);

    function stopTracking() {
        if (watchIdRef.current !== null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
        }

        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }

    useEffect(() => {
        return () => {
            activeRef.current = false;
            stopTracking();
        };
    }, []);

    const verifyLocation = () => {
        if (!pairId || !phoneSecret) {
            setStatus("Invalid pairing QR. Please scan a new QR.");
            return;
        }

        if (!navigator.geolocation) {
            setStatus("Geolocation is not supported by this browser.");
            return;
        }

        stopTracking();

        activeRef.current = true;
        submittedRef.current = false;

        let bestAccuracy = Infinity;

        setLoading(true);
        setCompleted(false);
        setAccuracy(null);
        setStatus("Searching for a sufficiently accurate GPS reading...");

        // Stop searching after 45 seconds
        timerRef.current = window.setTimeout(() => {
            if (!activeRef.current || submittedRef.current) return;

            activeRef.current = false;
            stopTracking();
            setLoading(false);

            if (bestAccuracy !== Infinity) {
                setStatus(
                    `Best GPS accuracy was ±${Math.round(bestAccuracy)} metres. ` +
                    "It is still above 50 metres. Move outdoors and try again."
                );
            } else {
                setStatus(
                    "Could not obtain a GPS reading. Check location permissions and try again."
                );
            }
        }, GPS_WAIT_TIME);

        const handlePosition = async (position) => {
            if (!activeRef.current || submittedRef.current) return;

            const teacherLat = position.coords.latitude;
            const teacherLon = position.coords.longitude;
            const teacherAccuracy = position.coords.accuracy;

            if (!Number.isFinite(teacherAccuracy)) return;

            if (teacherAccuracy < bestAccuracy) {
                bestAccuracy = teacherAccuracy;
            }

            setAccuracy(teacherAccuracy);

            if (teacherAccuracy > MAX_GPS_ACCURACY) {
                setStatus(
                    `Current GPS accuracy: ±${Math.round(teacherAccuracy)} m. ` +
                    `Best so far: ±${Math.round(bestAccuracy)} m. ` +
                    "Waiting for a better reading..."
                );
                return;
            }

            // An acceptable reading has been obtained
            submittedRef.current = true;
            activeRef.current = false;

            stopTracking();

            setStatus("Acceptable GPS reading found. Verifying location...");

            try {
                const response = await fetch(
                    `${API_URL}/api/teacher-pairing/submit`,
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            pairId,
                            phoneSecret,
                            teacherLat,
                            teacherLon,
                            teacherAccuracy
                        })
                    }
                );

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(
                        data.message || "Teacher verification failed."
                    );
                }

                setCompleted(true);

                setStatus(
                    "Teacher location verified successfully! Return to your laptop."
                );

            } catch (error) {
                setStatus(
                    error.message || "Could not connect to CampusPass."
                );
            } finally {
                setLoading(false);
            }
        };

        const handleError = (error) => {
            if (!activeRef.current) return;

            activeRef.current = false;
            stopTracking();
            setLoading(false);

            if (error.code === 1) {
                setStatus("Please allow location access on your phone.");
            } else if (error.code === 2) {
                setStatus("Phone location is unavailable. Check location services.");
            } else {
                setStatus("GPS request timed out. Please try again.");
            }
        };

        try {
            watchIdRef.current = navigator.geolocation.watchPosition(
                handlePosition,
                handleError,
                {
                    enableHighAccuracy: true,
                    timeout: 20000,
                    maximumAge: 0
                }
            );
        } catch {
            activeRef.current = false;
            stopTracking();
            setLoading(false);
            setStatus("Could not start GPS tracking.");
        }
    };

    return (
        <main style={styles.container}>
            <section style={styles.card}>
                <h1 style={styles.title}>CampusPass</h1>

                <h2>Teacher Location Verification</h2>

                <p style={styles.description}>
                    Your phone will continuously check GPS accuracy
                    before verifying the teacher's location.
                </p>

                {accuracy !== null && (
                    <div style={styles.accuracyBox}>
                        <p>Current GPS accuracy</p>
                        <strong>
                            ±{Math.round(accuracy)} metres
                        </strong>
                        <p>
                            Required: 50 metres or better
                        </p>
                    </div>
                )}

                <p
                    role="status"
                    aria-live="polite"
                    style={styles.status}
                >
                    {status}
                </p>

                {!completed && (
                    <button
                        type="button"
                        onClick={verifyLocation}
                        disabled={loading || !pairId || !phoneSecret}
                        style={{
                            ...styles.button,
                            opacity: loading ? 0.6 : 1
                        }}
                    >
                        {loading
                            ? "Checking GPS..."
                            : "Verify My Location"}
                    </button>
                )}

                {completed && (
                    <div style={styles.success}>
                        Teacher GPS verified!

                        <p>
                            Return to your laptop. The attendance QR
                            will appear automatically.
                        </p>
                    </div>
                )}

                <p style={styles.note}>
                    Maximum permitted GPS accuracy: 50 metres.
                    No inaccurate readings are accepted.
                </p>
            </section>
        </main>
    );
}

const styles = {
    container: {
        minHeight: "100vh",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        padding: "20px",
        background: "#f3f4f6",
        fontFamily: "Arial, sans-serif"
    },
    card: {
        width: "100%",
        maxWidth: "420px",
        padding: "28px",
        borderRadius: "14px",
        background: "#ffffff",
        textAlign: "center",
        boxShadow: "0 4px 18px rgba(0,0,0,0.08)"
    },
    title: {
        color: "#2563eb",
        marginBottom: "24px"
    },
    description: {
        color: "#555",
        lineHeight: 1.6
    },
    accuracyBox: {
        padding: "16px",
        marginTop: "20px",
        borderRadius: "8px",
        background: "#eff6ff",
        color: "#1d4ed8"
    },
    status: {
        padding: "12px",
        marginTop: "20px",
        background: "#f3f4f6",
        borderRadius: "8px",
        lineHeight: 1.5
    },
    button: {
        width: "100%",
        padding: "14px",
        marginTop: "16px",
        border: "none",
        borderRadius: "8px",
        background: "#2563eb",
        color: "#ffffff",
        fontSize: "16px",
        fontWeight: "bold",
        cursor: "pointer"
    },
    success: {
        marginTop: "20px",
        padding: "16px",
        borderRadius: "8px",
        background: "#dcfce7",
        color: "#166534",
        fontWeight: "bold",
        lineHeight: 1.6
    },
    note: {
        marginTop: "24px",
        fontSize: "13px",
        color: "#777"
    }
};

export default TeacherVerify;
