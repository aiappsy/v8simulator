import { db } from "./firebase";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";

export async function logAccess(email: string) {
  try {
    await addDoc(collection(db, "v8_access_logs"), {
      email,
      timestamp: serverTimestamp(),
      event: "login",
      userAgent: navigator.userAgent
    });
    console.log("Access logged to Firestore");
  } catch (error) {
    console.error("Error logging access:", error);
  }
}
