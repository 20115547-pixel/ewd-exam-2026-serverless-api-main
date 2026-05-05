import { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  QueryCommandInput,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import { Schedule, DBSchedule } from "../shared/types";
import {
  CookieMap,
  JwtToken,
  parseCookies,
  verifyToken,
} from "./utils";
import jwt from "jsonwebtoken";

const client = createDDbDocClient();

export const handler: APIGatewayProxyHandlerV2 = async (
  event: any,
  context
) => {
  try {
    console.log("Event: ", JSON.stringify(event));

    // Parse and validate authentication
    const cookies = parseCookies(event);
    if (!cookies || !cookies["id_token"]) {
      return {
        statusCode: 401,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ error: "Unauthorized: Missing authentication token" }),
      };
    }

    // Verify the JWT token
    const token = await verifyToken(
      cookies["id_token"],
      process.env.USER_POOL_ID,
      process.env.REGION || "eu-west-1"
    );

    if (!token) {
      return {
        statusCode: 401,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ error: "Unauthorized: Invalid token" }),
      };
    }

    // Decode token to get cognito:username (without verification since we already verified it)
    const decodedToken: any = jwt.decode(cookies["id_token"]);
    const username = decodedToken?.["cognito:username"];

    // Check if user is admin
    if (username !== "admin") {
      return {
        statusCode: 403,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ error: "Forbidden: Only admin users can add schedules" }),
      };
    }

    // Parse request body
    let schedule: Schedule;
    try {
      schedule = JSON.parse(event.body) as Schedule;
    } catch (e) {
      return {
        statusCode: 400,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ error: "Invalid request body" }),
      };
    }

    // Validate required fields
    if (!schedule.cinemaId || !schedule.movieId || !schedule.screenNo) {
      return {
        statusCode: 400,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          error: "Missing required fields: cinemaId, movieId, screenNo",
        }),
      };
    }

    // Check if a schedule already exists for the same cinema and screen
    const queryParams: QueryCommandInput = {
      TableName: process.env.TABLE_NAME,
      KeyConditionExpression: "pk = :pk AND sk = :sk",
      ExpressionAttributeValues: {
        ":pk": `s#${schedule.cinemaId}`,
        ":sk": `s#${schedule.movieId}`,
      },
    };

    const existingSchedule = await client.send(new QueryCommand(queryParams));

    if (existingSchedule.Items && existingSchedule.Items.length > 0) {
      // Check if the screen number matches
      const existing = existingSchedule.Items[0] as DBSchedule;
      if (existing.screenNo === schedule.screenNo) {
        return {
          statusCode: 409,
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            error: `Schedule already exists for cinema ${schedule.cinemaId} and screen ${schedule.screenNo}`,
          }),
        };
      }
    }

    // Create the DBSchedule item
    const dbSchedule: DBSchedule = {
      pk: `s#${schedule.cinemaId}`,
      sk: `s#${schedule.movieId}`,
      screenNo: schedule.screenNo,
    };

    // Put the schedule into DynamoDB
    await client.send(
      new PutCommand({
        TableName: process.env.TABLE_NAME,
        Item: {
          ...dbSchedule,
        },
      })
    );

    return {
      statusCode: 201,
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        message: "Schedule added successfully",
        data: schedule,
      }),
    };
  } catch (error: any) {
    console.log(JSON.stringify(error));
    return {
      statusCode: 500,
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ error: error.message || "Internal server error" }),
    };
  }
};

function createDDbDocClient() {
  const ddbClient = new DynamoDBClient({ region: process.env.REGION });
  const marshallOptions = {
    convertEmptyValues: true,
    removeUndefinedValues: true,
    convertClassInstanceToMap: true,
  };
  const unmarshallOptions = {
    wrapNumbers: false,
  };
  const translateConfig = { marshallOptions, unmarshallOptions };
  return DynamoDBDocumentClient.from(ddbClient, translateConfig);
}
