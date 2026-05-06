export const mockRooms = [
  { type: "Standard", price: "$100/night", capacity: 2, amenities: ["WiFi", "TV"] },
  { type: "Deluxe", price: "$150/night", capacity: 2, amenities: ["WiFi", "TV", "Mini-bar", "Ocean View"] },
  { type: "Suite", price: "$300/night", capacity: 4, amenities: ["WiFi", "TV", "Mini-bar", "Living Room", "Jacuzzi"] }
];

// Sample scenarios to populate text input for easy testing
export const scenarios = {
  English: "Hi, I would like to book a room for tomorrow.",
  Hindi: "नमस्ते, मुझे कल के लिए एक कमरा बुक करना है। (Namaste, mujhe kal ke liye ek kamra book karna hai.)",
  Malayalam: "നമസ്കാരം, എനിക്ക് നാളത്തേക്ക് ഒരു റൂം ബുക്ക് ചെയ്യണം. (Namaskaram, enikku nalathekku oru room book cheyyanam.)"
};
