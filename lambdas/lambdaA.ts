import { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  QueryCommandInput,
  GetCommand,
} from "@aws-sdk/lib-dynamodb";
import { Schedule, DBSchedule } from "../shared/types";

const client = createDDbDocClient();

export const handler: APIGatewayProxyHandlerV2 = async (event, context) => {
  try {
    console.log("Event: ", JSON.stringify(event));

    const cinemaId = event.pathParameters?.cinemaId;
    const movieId = event.queryStringParameters?.movieId;

    if (!cinemaId) {
      return {
        statusCode: 400,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ error: "Missing cinemaId" }),
      };
    }

    // Query all schedules for the cinema
    const queryParams: QueryCommandInput = {
      TableName: process.env.TABLE_NAME,
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: {
        ":pk": `s#${cinemaId}`,
      },
    };

    const queryResult = await client.send(new QueryCommand(queryParams));

    if (!queryResult.Items) {
      return {
        statusCode: 200,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify([]),
      };
    }

    // Convert DBSchedule items back to Schedule format
    let schedules: Schedule[] = queryResult.Items.map((item: any) => {
      const dbSchedule = item as DBSchedule;
      return {
        cinemaId,
        movieId: dbSchedule.sk.replace("s#", ""),
        screenNo: dbSchedule.screenNo,
      };
    });

    // Filter by movieId if provided
    if (movieId) {
      const filtered = schedules.filter((s) => s.movieId === movieId);
      if (filtered.length === 0) {
        return {
          statusCode: 400,
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            error: `No schedule found for movie ${movieId} in cinema ${cinemaId}`,
          }),
        };
      }
      // Return only the screenNo for the specified movie
      return {
        statusCode: 200,
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(filtered[0].screenNo),
      };
    }

    return {
      statusCode: 200,
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify(schedules),
    };
  } catch (error: any) {
    console.log(JSON.stringify(error));
    return {
      statusCode: 500,
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ error }),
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
