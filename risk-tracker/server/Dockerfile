FROM maven:3.9-eclipse-temurin-21 AS build

WORKDIR /app

# Resolve dependencies first so they are only re-downloaded when pom.xml changes
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -B -q dependency:go-offline

COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B -q package -DskipTests

FROM eclipse-temurin:21-jre-alpine

WORKDIR /app

COPY --from=build /app/target/risk-tracker-server.jar app.jar

ENV PORT=4003
EXPOSE 4003

ENTRYPOINT ["java", "-jar", "app.jar"]
