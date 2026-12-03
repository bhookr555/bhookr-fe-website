import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { collection, flat } from "@/lib/db/docstore";
import { getAuthenticatedUser } from "@/lib/api-auth";

const addresses = collection("user_addresses");

// The signed-in user's uid from the Firebase ID token. (Formerly an unverified
// x-user-id header, which anyone could set.)
async function currentUserId(request: NextRequest): Promise<string | null> {
  const user = await getAuthenticatedUser(request).catch(() => null);
  return user?.uid ?? null;
}

const AddressSchema = z.object({
  fullName: z.string().min(2),
  phone: z.string().min(10),
  address: z.string().min(5),
  city: z.string().min(2),
  state: z.string().min(2),
  pinCode: z.string().min(6).max(6),
  isDefault: z.boolean().optional(),
});

// GET - Fetch all saved addresses for user
export async function GET(request: NextRequest) {
  try {
    const userId = await currentUserId(request);
    
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const list = (await addresses.where("userId", "==", userId).get()).map(flat);

    return NextResponse.json({ success: true, addresses: list });
  } catch (error) {
    console.error("Error fetching addresses:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch addresses" },
      { status: 500 }
    );
  }
}

// POST - Add new address
export async function POST(request: NextRequest) {
  try {
    const userId = await currentUserId(request);
    
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const addressData = AddressSchema.parse(body);

    // If this is the default address, unset all other defaults
    if (addressData.isDefault) {
      const defaults = await addresses.where("userId", "==", userId).where("isDefault", "==", true).get();
      await Promise.all(defaults.map((d) => addresses.update(d.id, { isDefault: false })));
    }

    const newId = await addresses.add({
      ...addressData,
      userId,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      address: { id: newId, ...addressData },
    });
  } catch (error) {
    console.error("Error adding address:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: "Invalid address data", details: error.issues },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { success: false, error: "Failed to add address" },
      { status: 500 }
    );
  }
}

// PUT - Update address
export async function PUT(request: NextRequest) {
  try {
    const userId = await currentUserId(request);
    
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { id, ...addressData } = body;
    
    if (!id) {
      return NextResponse.json(
        { success: false, error: "Address ID required" },
        { status: 400 }
      );
    }

    const validatedData = AddressSchema.parse(addressData);

    const existing = await addresses.get(String(id));
    if (!existing || existing.data.userId !== userId) {
      return NextResponse.json(
        { success: false, error: "Address not found" },
        { status: 404 }
      );
    }

    // If setting as default, unset other defaults
    if (validatedData.isDefault) {
      const defaults = await addresses.where("userId", "==", userId).where("isDefault", "==", true).get();
      await Promise.all(defaults.filter((d) => d.id !== id).map((d) => addresses.update(d.id, { isDefault: false })));
    }

    await addresses.update(String(id), {
      ...validatedData,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      address: { id, ...validatedData },
    });
  } catch (error) {
    console.error("Error updating address:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: "Invalid address data", details: error.issues },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { success: false, error: "Failed to update address" },
      { status: 500 }
    );
  }
}

// DELETE - Delete address
export async function DELETE(request: NextRequest) {
  try {
    const userId = await currentUserId(request);
    
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    
    if (!id) {
      return NextResponse.json(
        { success: false, error: "Address ID required" },
        { status: 400 }
      );
    }

    const existing = await addresses.get(id);
    if (!existing || existing.data.userId !== userId) {
      return NextResponse.json(
        { success: false, error: "Address not found" },
        { status: 404 }
      );
    }

    await addresses.delete(id);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting address:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete address" },
      { status: 500 }
    );
  }
}
